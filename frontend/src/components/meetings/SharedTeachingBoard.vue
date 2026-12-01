<template>
  <section class="teaching-board" :class="{'canvas-editor':canvasMode}" aria-label="Shared whiteboard" tabindex="0" @keydown="canvasShortcut">
    <div v-if="canvasMode" class="canvas-toolbar" role="toolbar" aria-label="Canvas tools">
      <button v-for="(icon,name) in toolIcons" :key="name" :title="toolHints[name]" :aria-label="name" :aria-pressed="tool===name && (name!=='Pen'||shape==='freehand')" @click="chooseTool(name)" :disabled="!editable && name!=='Hand' && name!=='Select'"><component :is="icon" :size="19" aria-hidden="true"/><small>{{name}}</small></button>
      <button title="Shapes (S)" aria-label="Shapes" :aria-pressed="tool==='Pen'&&shape!=='freehand'" :disabled="!editable" @click="chooseTool('Pen', 'rectangle')"><Shapes :size="19" aria-hidden="true"/><small>Shapes</small></button>
      <span class="toolbar-divider"/>
      <template v-if="host">
        <button title="Insert text box" aria-label="Add text box" :aria-pressed="composingText" @click="toggleComposer('text')"><Type :size="19" aria-hidden="true"/><small>Text</small></button>
        <button title="Insert a question" :aria-pressed="composing" @click="toggleComposer('question')"><Plus :size="19" aria-hidden="true"/><small>Question</small></button>
        <button ref="toolsButton" title="Browse teaching tools" aria-label="Teaching tools" :aria-expanded="picking && !settingsOpen" :aria-pressed="picking && !settingsOpen" @click="togglePicker"><Grid2X2 :size="19" aria-hidden="true"/><small>Tools</small></button>
        <button v-if="teachingTools" type="button" title="Insert a sand timer on the shared whiteboard" aria-label="Insert sand timer" :disabled="busy" @click="addTool(ids.timer)"><Hourglass :size="19" aria-hidden="true"/><small>Timer</small></button>
        <button title="Clear this page" aria-label="Clear page" :aria-pressed="confirmClear" @click="confirmClear=!confirmClear"><Trash2 :size="19" aria-hidden="true"/><small>Clear</small></button>
      </template>
      <button title="Undo last change" aria-label="Undo" :disabled="host?!undoStack.length:!undoItem" @click="host?undoObject():visibility(undoItem,false)"><Undo2 :size="19" aria-hidden="true"/></button><button title="Redo last change" aria-label="Redo" :disabled="host?!redoStack.length:!redoItem" @click="host?redoObject():visibility(redoItem,true)"><Redo2 :size="19" aria-hidden="true"/></button>
      <button v-if="host" class="editing-lock" :aria-pressed="displayedPageLock" :title="displayedPageLock?'Unlock student editing':'Lock student editing'" @click="toggleEditing" :disabled="busy || pendingPageLock !== null"><component :is="displayedPageLock?LockKeyhole:LockKeyholeOpen" :size="19" aria-hidden="true"/><small>{{displayedPageLock?'Unlock student editing':'Lock student editing'}}</small></button>
      <details v-if="host" class="canvas-menu"><summary title="Page options">•••</summary><div><label>Background<select :value="page.surface" @change="post('board_surface',{surface:$event.target.value})"><option v-for="v in ['dots','blank','lined','grid']" :key="v">{{v}}</option></select></label><button :disabled="!ownInk.some(i=>i.visible)||busy" @click="clearOwnInk">Clear my ink</button><button v-if="lastClear&&!restored" @click="post('board_restore',{targetId:lastClear.id})">Restore last cleared page</button></div></details>
    </div>
    <div v-if="canvasMode && editable && ['Pen','Highlight','Eraser'].includes(tool)" class="pen-options" role="group" aria-label="Pen settings"><div class="ink-palette" role="group" aria-label="Ink color"><button v-for="color in palette" :key="color" :style="{background:color}" :aria-label="'Ink '+color" :aria-pressed="ink===color" @click="ink=color"/><input type="color" v-model="ink" aria-label="Custom ink color"/></div><label>Width<select v-model.number="width"><option v-for="w in [2,4,8,14]" :key="w">{{w}}</option></select></label><label>Shape<select v-model="shape"><option v-for="v in ['freehand','line','rectangle','ellipse']" :key="v">{{v}}</option></select></label></div>
    <div v-if="!canvasMode" class="board-bar">
      <template v-if="host"
        ><label
          >Page
          <select :value="boardId" @change="openPage(Number($event.target.value))">
            <option v-for="(b, i) in pages" :key="b.id" :value="b.id">{{ i + 1 }}</option>
          </select></label
        >
        <button type="button" @click="newPage">New page</button>
        <label
          >Background<select
            :value="page.surface"
            aria-label="Board background"
            @change="post('board_surface', { surface: $event.target.value })"
          >
            <option value="dots">Dots</option>
            <option value="blank">Blank</option>
            <option value="lined">Lined</option>
            <option value="grid">Grid</option>
          </select></label
        >
        <button type="button" class="accent" @click="toggleComposer('question')">Insert question</button>
        <button v-if="teachingTools" type="button" :aria-expanded="picking" @click="picking=!picking">Teaching tools</button>
        <button type="button" @click="toggleComposer('text')">Add text box</button>
        <button
          type="button"
          :aria-pressed="!page.locked"
          @click="post('board_lock', { locked: !page.locked })"
        >
          {{ page.locked ? 'Unlock student editing' : 'Lock student editing' }}
        </button></template
      >
      <span class="board-status" :class="{locked:page.locked}" role="status">{{
        page.locked ? 'LOCKED · Tutor only' : 'OPEN · You can write now'
      }}</span>
    </div>
    <form v-if="host && composingText" class="composer text-composer" @submit.prevent="presentText">
      <label class="wide">Text box<textarea ref="textInput" v-model="textDraft" required maxlength="1200" rows="2" /></label>
      <button class="accent" type="submit" :disabled="busy || !textDraft.trim()">Add text</button>
      <button type="button" @click="composingText=false">Cancel</button>
    </form>
    <form v-if="host && composing" class="composer" @submit.prevent="present">
      <label v-if="goals.length"
        >Learning goal<select v-model="goalId" @change="useGoal">
          <option :value="null">General practice</option>
          <option v-for="g in goals" :key="g.id" :value="Number(g.id)">{{ g.title }}</option>
        </select></label
      >
      <label>Skill<input v-model="skill" maxlength="100" placeholder="Equivalent fractions" /></label
      ><label>Grade or level<input v-model="grade" maxlength="30" /></label>
      <label
        >Response<select aria-label="Response" v-model="format">
          <option value="text">Typed answer</option>
          <option value="choice">Multiple choice</option>
          <option value="ink">Handwriting</option>
          <option value="example">Worked example</option>
        </select></label
      >
      <template v-if="generate"
        ><label class="wide"
          >Practice parameters<input
            v-model="parameters"
            maxlength="500"
            placeholder="Use equal-size wholes and denominators under 12" /></label
        ><button type="button" :disabled="generating" @click="draft">
          {{ generating ? 'Generating…' : 'Draft with AI' }}
        </button></template
      >
      <label class="wide"
        >Question or example<textarea v-model="question" required maxlength="1200" rows="6" />
      </label>
      <label v-if="format === 'choice'" class="wide"
        >Choices, one per line<textarea v-model="choices" required rows="3" />
      </label>
      <label
        >Math diagram<select v-model="modelType" aria-label="Math diagram">
          <option value="">None</option>
          <option value="fraction_strip">Fraction strip</option>
          <option value="number_line">Number line</option>
        </select></label
      >
      <template v-if="modelType"
        ><label
          >Equal parts<input type="number" v-model.number="parts" min="2" max="12" required /></label
        ><label
          >{{ modelType === 'fraction_strip' ? 'Shaded parts' : 'Mark at'
          }}<input type="number" v-model.number="mark" min="0" :max="parts" required /></label
      ></template>
      <WorksheetExcerpt
        v-if="host"
        class="wide"
        :materials="materials"
        :read-material="readMaterial"
        @selected="excerpt = $event"
      />
      <p v-if="composerError" class="wide" role="alert">{{ composerError }}</p>
      <button class="accent" type="submit" :disabled="generating || busy">Share on board</button
      ><button type="button" @click="composing = false">Cancel</button>
    </form>
    <div v-if="editable && !canvasMode" class="board-bar tools" aria-label="Drawing tools">
      <button v-for="t in tools" :key="t" type="button" :aria-pressed="tool === t" @click="tool = t">
        {{ t }}
      </button>
      <label v-if="tool === 'Pen'"
        >Stroke<select v-model="shape" aria-label="Stroke shape">
          <option value="freehand">Freehand</option>
          <option value="line">Line</option>
          <option value="rectangle">Rectangle</option>
          <option value="ellipse">Ellipse</option>
        </select></label
      >
      <div class="ink-palette" role="group" aria-label="Ink color"><button v-for="color in palette" :key="color" type="button" :style="{background:color}" :aria-label="'Ink '+color" :aria-pressed="ink===color" @click="ink=color"></button><label>Ink <input v-model="ink" type="color" aria-label="Custom ink color" /></label></div><label
        >Width
        <select v-model.number="width">
          <option v-for="w in [2, 4, 8, 14]" :key="w">{{ w }}</option>
        </select></label
      >
      <button :disabled="!undoItem" @click="visibility(undoItem, false)">Undo</button
      ><button :disabled="!redoItem" @click="visibility(redoItem, true)">Redo</button>
      <button v-if="host" :disabled="!ownInk.some(i=>i.visible)||busy" @click="clearOwnInk">Clear my ink</button><button v-if="host" @click="confirmClear = true">Clear page</button><button v-if="host&&lastClear&&!restored" :disabled="busy" @click="post('board_restore',{targetId:lastClear.id})">Restore last cleared page</button>
    </div>
    <div v-if="host && confirmClear" class="board-bar" role="group" aria-label="Confirm clear">
      Clear all ink, text, questions and tools on this page?<button :disabled="busy" @click="clear">Clear everything</button
      ><button @click="confirmClear = false">Keep page</button>
    </div>
    <div class="canvas-layout" :class="{'with-inspector':canvasMode&&host&&(picking||(settingsOpen&&selected))}">
    <div class="canvas-main">
    <div ref="viewport" :class="{'sheet-viewport': scaledBoard, panning:tool==='Hand', 'fit-viewport':scaledBoard && zoom===1}" @pointerdown="beginPan">
      <div :style="scaledBoard ? {width: scale * 1000 + 'px',height:scale * 700 + 'px',position:'relative',margin:'0 auto',left:panOffset.x+'px',top:panOffset.y+'px'} : {}">
    <div
      :style="scaledBoard ? {width:'1000px',height:'700px',position:'absolute',transform:'scale('+scale+')',transformOrigin:'top left',overflow:'hidden'} : {}"
      ref="surface"
      class="sheet"
      :data-surface="page.surface"
      :class="{ inking: editable && ['Pen','Highlight','Eraser'].includes(tool) }" @pointerdown.self="tool === 'Select' && clearSelection()"
    >
      <p v-if="!visible.length" class="empty">
        {{
          host ? 'Add a question or draw a worked example.' : 'Your tutor will share the lesson here.'
        }}
      </p>
      <article v-for="item in prompts" :key="item.id" class="question" :class="{axisCard:item.payload.teachingTool?.toolId===ids.line,'canvas-object':canvasMode,selected:canvasMode&&host&&selection.includes(item.id),'tool-object':canvasMode&&item.payload.teachingTool,'fraction-palette-object':canvasMode&&item.payload.teachingTool?.template==='free-board'}" :style="cardStyle(item)" :tabindex="canvasMode?0:undefined" :aria-label="canvasMode?item.payload.prompt:undefined" @pointerdown.capture="selectObject($event,item)" @keydown="canvasMode&&keyMove($event,item,'move')">
        <template v-if="canvasMode && selection.includes(item.id) && host && item.payload.teachingTool?.template!=='free-board'"><div class="object-actions" :style="objectActionsStyle(item)" @pointerdown.stop><button title="Drag selected object" aria-label="Move selected object" @pointerdown="beginMove($event,item,'move')"><Move :size="17" aria-hidden="true"/></button><button title="Object settings" aria-label="Object settings" @click="showObjectSettings(item)"><Settings2 :size="17" aria-hidden="true"/></button><button :title="objectLocked(item)?'Unlock object':'Lock object'" :aria-pressed="objectLocked(item)" :disabled="hasPendingLock(item)" @click="lockObject(item,!objectLocked(item))"><component :is="objectLocked(item)?LockKeyhole:LockKeyholeOpen" :size="17" aria-hidden="true"/></button><button v-if="item.payload.teachingTool && item.payload.teachingTool.toolId !== ids.timer" :title="'Switch instruction mode · '+modes[modeFor(item)]" aria-label="Switch instruction mode" @click="cycleMode(item)" :disabled="busy || !!toolStates[item.id]"><Users :size="17" aria-hidden="true"/></button><button v-if="item.payload.teachingTool" title="Reset tool to its inserted state; Undo is available" aria-label="Reset selected tool" @click="resetTool(item)"><RotateCcw :size="17" aria-hidden="true"/></button><button title="Duplicate selected object" @click="duplicate(item)"><Copy :size="17" aria-hidden="true"/></button><button title="Bring to front" @click="setObject(item,{layer:topLayer+1})"><ArrowUpToLine :size="17" aria-hidden="true"/></button><button title="Send to back" @click="setObject(item,{layer:bottomLayer-1})"><ArrowDownToLine :size="17" aria-hidden="true"/></button><button title="Remove selected object" @click="visibility(item,false)"><Trash2 :size="17" aria-hidden="true"/></button></div><button v-if="!objectLocked(item)" class="object-resize" aria-label="Resize selected object" title="Drag to resize, or use arrow keys" @pointerdown.stop="beginMove($event,item,'resize')" @keydown.stop="keyMove($event,item,'resize')"/></template>
        <div v-if="!canvasMode" class="question-top"><button v-if="host" type="button" class="remove-item" aria-label="Remove this item" @click="visibility(item,false)">×</button>
          <span>{{
            item.payload.skill || (item.payload.format === 'example' ? 'Worked example' : 'Practice')
          }}</span
          ><button
            v-if="host"
            class="handle"
            type="button"
            @pointerdown="beginMove($event, item, 'move')"
            @keydown="keyMove($event, item, 'move')"
            aria-label="Move question. Use arrow keys."
          >
            Move
          </button>
        </div>
        <img
          v-if="item.payload.excerpt"
          class="excerpt"
          :src="item.payload.excerpt.image"
          :alt="item.payload.excerpt.label"
        />
        <strong v-if="!canvasMode || !item.payload.teachingTool">{{ item.payload.prompt }}</strong>
        <button v-if="host && canvasMode && item.payload.teachingTool?.template === 'free-board' && !item.payload.teachingTool.pieces.length && !selection.includes(item.id)" class="fraction-placeholder" @click="selection=[item.id]">Fraction tiles</button>
        <TeachingToolActivity v-if="item.payload.teachingTool && teachingTools" :s="toolStates[item.id] || item.payload.teachingTool" :canvas="canvasMode" :selected="selected?.id === item.id" :inspector="inspector" :tray="tray" @activate="selection=[item.id]" @settings="showObjectSettings(item)" @cycle-mode="cycleMode(item)" :collaborate-tools="page.collaborateTools" :board-surface="scaledBoard ? surface : null" :object-origin="{x:item.payload.x*5,y:item.payload.y*3.5}" :layer="selection.includes(item.id)?10000:layerOrder.indexOf(item.id)+1" :host="host" :busy="busy || !!toolStates[item.id]" :editable="editable && (host || !item.payload.locked)" :send="command=>toolCommand(item,command)"/>
        <div
          v-if="item.payload.model"
          class="math-model"
          role="img"
          :aria-label="diagramLabel(item.payload.model)"
        >
          <template v-if="item.payload.model.type === 'fraction_strip'"
            ><i
              v-for="n in item.payload.model.parts"
              :key="n"
              :class="{ shaded: n <= item.payload.model.mark }"
          /></template>
          <div v-else class="number-line">
            <span
              v-for="n in item.payload.model.parts + 1"
              :key="n"
              :class="{ marked: n - 1 === item.payload.model.mark }"
              >{{ n - 1 }}</span
            >
          </div>
        </div>
        <template v-if="item.payload.format === 'choice'"
          ><label v-for="option in item.payload.options" :key="option" class="choice"
            ><input
              type="radio"
              :name="'question-' + item.id"
              :value="option"
              v-model="responses[item.id]"
              :disabled="host || !editable"
            />{{ option }}</label
          ></template
        >
        <label v-if="item.payload.format === 'text' && !host"
          >Your answer<input
            v-model="responses[item.id]"
            :disabled="!editable"
            maxlength="2000"
            @focus="activePrompt = item.id"
        /></label>
        <button
          v-if="!host && ['choice', 'text'].includes(item.payload.format)"
          :disabled="!editable || busy || !responses[item.id]?.trim()"
          @click="post('board_answer', { targetId: item.id, answer: responses[item.id] })"
        >
          Submit answer
        </button>
        <button
          v-if="editable && item.payload.format === 'ink'"
          @click="
            activePrompt = item.id;
            tool = 'Pen';
          "
        >
          Write on this question
        </button>
        <label v-if="host && rateActivity && !canvasMode" class="rating"
          >Tutor rating<select
            aria-label="Tutor rating"
            :value="page.reviews.get(item.id) || localRatings[item.id] || ''"
            :disabled="!!page.reviews.get(item.id) || !!localRatings[item.id] || reviewing"
            @change="rate(item, $event)"
          >
            <option value="">Choose an observation</option>
            <option value="not_observed">Not assessed</option>
            <option value="emerging">1 · Emerging</option>
            <option value="developing">2 · Developing</option>
            <option value="nearly_secure">3 · Nearly secure</option>
            <option value="secure">4 · Secure independently</option>
          </select></label
        >
        <small v-if="page.answers.has(item.id)"
          >Submitted · {{ page.answers.get(item.id).payload.answer }}</small
        >
        <button
          v-if="host && !canvasMode"
          class="handle resize"
          type="button"
          @pointerdown="beginMove($event, item, 'resize')"
          @keydown="keyMove($event, item, 'resize')"
          aria-label="Resize question. Use arrow keys."
        >
          Resize
        </button>
      </article>
      <svg class="ink-layer"
        ref="svg"
        viewBox="0 0 1000 700"
        preserveAspectRatio="none"
        aria-label="Ink layer"
        @pointerdown="beginInk"
        @pointermove="moveInk"
        @pointerup="endInk"
        @pointercancel="cancelInk"
        @lostpointercapture="cancelInk"
      >
        <polyline
          v-for="item in strokes"
          :key="item.id"
          :points="coords(item.payload.points)"
          :stroke="item.payload.color"
          :stroke-width="item.payload.width || 4"
          :opacity="item.payload.highlight ? 0.35 : 1"
          :class="{ erasable: editable && tool === 'Eraser' && (host || item.actor === actor) }"
          :data-stroke-id="item.id"
        />
        <polyline
          v-for="pending in pageInk"
          :key="pending.id"
          :points="coords(pending.points)"
          :stroke="pending.color"
          :stroke-width="pending.width"
          :opacity="pending.highlight ? 0.35 : 1"
        />
        <polyline
          v-if="line.length"
          :points="coords(line)"
          :stroke="ink"
          :stroke-width="width"
          :opacity="tool === 'Highlight' ? 0.35 : 1"
        />
      </svg>
    </div>
    </div></div>
    <div v-if="canvasMode" ref="tray" class="manipulative-tray" :class="{empty:!selected}" aria-label="Selected tool tray"/>
    <footer v-if="canvasMode" class="canvas-footer"><button v-if="host" aria-label="Previous page" :disabled="busy || pageIndex<=0" @click="openPage(pages[pageIndex-1].id)">‹</button><span>Page {{pageIndex+1}} of {{pages.length}}</span><button v-if="host" aria-label="Next page" :disabled="busy || pageIndex>=pages.length-1" @click="openPage(pages[pageIndex+1].id)">›</button><button v-if="host" :disabled="busy" @click="newPage">＋ New page</button><span class="footer-spacer"/><span class="student-state">{{displayedPageLock?'Tutor demonstrating':'Student editing open'}}</span><button v-if="panOffset.x || panOffset.y" @click="resetPan">Recenter</button><button @click="zoom=Math.max(1,zoom-.25)" aria-label="Zoom out">−</button><select aria-label="Board zoom" v-model.number="zoom"><option :value="1">Fit</option><option v-for="v in [1.25,1.5,1.75,2,2.5,3]" :key="v" :value="v">{{v*100}}%</option></select><button @click="zoom=Math.min(3,zoom+.25)" aria-label="Zoom in">＋</button></footer>
    </div>
    <aside v-if="canvasMode && host && (picking || (settingsOpen && selected))" class="canvas-inspector" aria-label="Object properties and tools" @keydown.esc="escapePanel">
      <header>
        <strong ref="panelHeading" tabindex="-1">{{ settingsOpen && selected ? selected.payload.prompt : 'Teaching tools' }}</strong>
        <button :aria-label="settingsOpen && selected ? 'Close object settings' : 'Close teaching tools'" @click="closePanel">×</button>
      </header>
      <section v-if="picking" v-show="!settingsOpen || !selected" class="library-panel">
        <details ref="plannedSection" class="planned-tools">
          <summary>From the learning plan</summary>
          <p v-if="loadingPlanned" role="status">Loading planned activities…</p>
          <p v-if="track?.bundle"><strong>{{ formatPlanTitle(track.bundle.plan?.title, true) || track.subject?.subject_label }}</strong></p>
          <p v-if="!planned.length && !loadingPlanned">{{ track?.bundle ? 'No teaching activities have been saved for this plan yet.' : track ? 'The linked subject is awaiting an approved learning plan.' : 'No approved learning plan is linked to this session yet.' }}</p>
          <div v-if="linkedSubjectId && linkLearningPlan">
            <div v-if="canEditPlanLink && !choosingPlan" class="plan-link-actions">
              <button v-if="alternativePlans.length" type="button" :disabled="planLinkBusy" @click="openPlanChoices">Change linked plan</button>
              <button type="button" :disabled="planLinkBusy" @click="updatePlanLink(null)">Unlink plan</button>
            </div>
            <p v-else-if="learningContext?.planLink?.restriction">{{ learningContext.planLink.restriction }}</p>
          </div>
          <form v-if="canEditPlanLink && (!linkedSubjectId || choosingPlan) && alternativePlans.length" class="plan-link-form" @submit.prevent="updatePlanLink(selectedPlan)">
            <label>Approved plan<select ref="planSelect" v-model.number="selectedPlan" :disabled="linkingPlan" required>
              <option disabled value="">Choose a plan</option>
              <option v-for="option in alternativePlans" :key="option.subjectId" :value="option.subjectId">{{ option.subjectLabel }} · {{ formatPlanTitle(option.planTitle, true) }}</option>
            </select></label>
            <div class="plan-link-actions">
              <button type="submit" :disabled="!selectedPlan || planLinkBusy">{{ linkingPlan ? 'Saving…' : linkedSubjectId ? 'Save plan change' : 'Link plan to this session' }}</button>
              <button v-if="choosingPlan" type="button" :disabled="linkingPlan" @click="cancelPlanChoice">Cancel</button>
            </div>
          </form>
          <p v-if="planLinkError" role="alert">{{ planLinkError }}</p>
          <p v-if="planLinkNotice" role="status">{{ planLinkNotice }}</p>
          <button v-for="a in planned" :key="a.goalId+'-'+a.day+'-'+a.toolId+'-'+a.mode" type="button" :disabled="planLinkBusy" @click="usePlanned(a)">
            {{a.day}} · {{toolTitle(a.toolId)}} · {{a.goalTitle}}
            <small class="planned-tool-details">{{activityGradeLabel(a.instructionalGrade ?? track?.subject?.school_grade)}} · {{modes[a.mode]}}</small>
          </button>
        </details>
        <ToolPicker compact :grade="grade" :skill="skill" :disabled="busy" :preference-key="agencyId && actor ? agencyId+'.'+actor : ''" action-label="Insert" placeable @grade="grade=$event" @place="insertTool" @choose="(id, word) => insertTool(id, null, word)"/>
      </section>
      <template v-if="settingsOpen && selected">
        <div ref="inspector" class="tool-properties"/>
        <details class="object-options">
          <summary>Object settings</summary>
          <div>
            <label><input type="checkbox" :checked="objectLocked(selected)" :disabled="hasPendingLock(selected)" @change="lockObject(selected,$event.target.checked)"/>Lock object</label>
            <button @click="restoreSize(selected)">Restore size</button>
            <button v-if="selected.payload.teachingTool" @click="resetTool(selected)">Reset tool</button>
            <button @click="stepLayer(selected,1)">Bring forward</button>
            <button @click="stepLayer(selected,-1)">Send backward</button>
            <button v-if="selection.length>1" @click="groupSelection">Group selection</button>
            <button v-if="selected.payload.groupId" @click="ungroupSelection">Ungroup</button>
          </div>
        </details>
      </template>
    </aside></div>
    <p v-if="notify" role="status">{{ notify }}</p>
  </section>
</template>
<script setup>
import { computed, ref, reactive, watch, onMounted, onBeforeUnmount, defineAsyncComponent, nextTick, toRaw } from 'vue';
import { formatPlanTitle } from '../../config/learningPlanWorkspace.js';
import { activityGradeLabel } from '../../config/teachingTools/planActivityView.js';
import { ids, modes, tools as registry } from '../../config/teachingTools/catalog.js';
const ToolPicker = defineAsyncComponent(() => import('../tutoring/tools/ToolPicker.vue'));
const TeachingToolActivity = defineAsyncComponent(() => import('../tutoring/tools/TeachingToolActivity.vue'));
import { MousePointer2, Hand, Pencil, Highlighter, Eraser, Shapes, Type, Plus, Grid2X2, Undo2, Redo2, LockKeyhole, LockKeyholeOpen, Move, Settings2, Copy, ArrowUpToLine, ArrowDownToLine, Trash2, RotateCcw, Users, Hourglass } from '@lucide/vue';
import {toolSize, placeObject, geometryOf} from './canvasLayout.js';
import { applyToolAction, effectiveToolMode } from '../../config/teachingTools/instances.js';
import { teachingPage } from './teachingBoard';
const WorksheetExcerpt = defineAsyncComponent(() => import('./WorksheetExcerpt.vue'));
const props = defineProps({
  boardId: { type: Number, required: true },
  events: { type: Array, required: true },
  host: Boolean,
  actor: String,
  save: { type: Function, required: true },
  generate: Function,
  rateActivity: Function,
  learningContext: Object,
  refreshLearningContext: Function,
  linkLearningPlan: Function,
  materials: Array,
  readMaterial: Function,
  teachingTools:Boolean,
  agencyId:Number,
  overlay:Boolean,
  busy: Boolean
});
const canvasMode = computed(()=>props.teachingTools && !props.overlay);
const inspector=ref(null),tray=ref(null),selection=ref([]),toolStates=reactive({});
const toolIcons={Select:MousePointer2,Hand,Pen:Pencil,Highlight:Highlighter,Eraser};
const toolHints={Select:'Select (V)',Hand:'Pan (H)',Pen:'Pen (P)',Highlight:'Highlight (M)',Eraser:'Erase own ink (E)'};
const emit=defineEmits(['panel-change']);
const viewport = ref(null), viewportWidth = ref(1000), viewportHeight=ref(700), zoom = ref(1);
const panOffset = ref({ x: 0, y: 0 });
const scaledBoard = computed(() => props.teachingTools && !props.overlay);
const scale = computed(() => Math.min(viewportWidth.value / 1000, viewportHeight.value / 700) * zoom.value);
let observer;
onMounted(() => {
  if (!viewport.value || !globalThis.ResizeObserver) return;
  observer = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width > 0) viewportWidth.value = entry.contentRect.width;
    if (entry.contentRect.height > 0) viewportHeight.value = entry.contentRect.height;
  });
  observer.observe(viewport.value);
});
onBeforeUnmount(() => observer?.disconnect());
const surface = ref(null),
  svg = ref(null),
  tool = ref('Select'),
  ink = ref('#16314d'),
  width = ref(4),
  line = ref([]),
  activePrompt = ref(null),
  notify = ref(''),
  confirmClear = ref(false);
const composing = ref(false),
  composingText = ref(false),
  textInput = ref(null),
  textDraft = ref(''),
  format = ref('text'),
  question = ref(''),
  choices = ref(''),
  goalId = ref(null),
  grade = ref(''),
  skill = ref(''),
  parameters = ref(''),
  excerpt = ref(null),
  generating = ref(false),
  composerError = ref(''),
  responses = reactive({});
const picking = ref(false), settingsOpen = ref(false);
function clearSelection() {
  selection.value = [];
  settingsOpen.value = false;
}
const toolsButton = ref(null), panelHeading = ref(null), loadingPlanned = ref(false);
async function closePanel() {
  if (settingsOpen.value && selected.value) {
    settingsOpen.value = false;
    if (picking.value) {
      await nextTick();
      panelHeading.value?.focus();
    }
  } else if (picking.value) {
    picking.value = false;
    await nextTick();
    toolsButton.value?.focus();
  }
}
const selectedPlan = ref(''), linkingPlan = ref(false), choosingPlan = ref(false);
const planLinkError = ref(''), planLinkNotice = ref(''), plannedSection = ref(null), planSelect = ref(null);
const planLinkBusy = computed(() => props.busy || loadingPlanned.value || linkingPlan.value);
async function openPlanChoices() {
  choosingPlan.value = true;
  await nextTick();
  planSelect.value?.focus();
}
async function cancelPlanChoice() {
  choosingPlan.value = false;
  selectedPlan.value = '';
  await nextTick();
  plannedSection.value?.querySelector('summary')?.focus();
}
async function updatePlanLink(subjectId) {
  if ((subjectId !== null && !subjectId) || planLinkBusy.value || !canEditPlanLink.value) return;
  linkingPlan.value = true;
  planLinkError.value = '';
  planLinkNotice.value = '';
  try {
    await props.linkLearningPlan(subjectId, linkedSubjectId.value);
    planLinkNotice.value = subjectId === null ? 'Learning plan unlinked.' : 'Linked learning plan saved.';
    await cancelPlanChoice();
  } catch (failure) {
    planLinkError.value = failure.response?.data?.error?.message || 'The plan link could not be saved. Try again.';
    if (failure.response?.status === 409) await props.refreshLearningContext?.();
  } finally {
    linkingPlan.value = false;
  }
}
function escapePanel(event) {
  if (event.target.closest('dialog[open]')) return;
  event.preventDefault();
  event.stopPropagation();
  void closePanel();
}
async function togglePicker() {
  if (picking.value && !settingsOpen.value) return closePanel();
  picking.value = true;
  settingsOpen.value = false;
  await nextTick();
  if (!picking.value || settingsOpen.value) return;
  panelHeading.value?.focus();
  if (props.refreshLearningContext) {
    loadingPlanned.value = true;
    try {
      await props.refreshLearningContext();
    } finally {
      loadingPlanned.value = false;
    }
  }
}
async function toggleComposer(which) {
  if (which === 'text') {
    composing.value = false;
    composingText.value = !composingText.value;
    if (composingText.value) {
      await nextTick();
      textInput.value?.focus();
    }
  } else {
    composingText.value = false;
    composing.value = !composing.value;
  }
}
function chooseTool(name, stroke = 'freehand') {
  cancelInk();
  tool.value = name;
  if (name === 'Pen') shape.value = stroke;
}
const pendingPageLock = ref(null), pendingObjectLocks = reactive({});
const displayedPageLock = computed(() => pendingPageLock.value?.locked ?? page.value.locked);
const hasPendingLock = item => Object.hasOwn(pendingObjectLocks, item.id);
const objectLocked = item => pendingObjectLocks[item.id] ?? !!item.payload.locked;
async function toggleEditing() {
  if (pendingPageLock.value) return;
  const locked = !page.value.locked, boardId = props.boardId;
  pendingPageLock.value = {locked, boardId};
  try {
    return await post('board_lock', {locked, ...(!locked && props.teachingTools ? {collaborateTools: true} : {})});
  } finally {
    if (pendingPageLock.value?.boardId === boardId) pendingPageLock.value = null;
  }
}
async function lockObject(item, locked) {
  if (hasPendingLock(item)) return;
  pendingObjectLocks[item.id] = locked;
  try {
    await setObject(item, {locked});
  } finally {
    delete pendingObjectLocks[item.id];
  }
}
const toolTitle = id => registry.find(item=>item.id===id)?.title;
const planned = computed(()=>goals.value.flatMap(g=>(g.metadata_json?.teachingActivities||[]).map(a=>({...a,goalId:Number(g.id),goalTitle:g.title}))));
function insertTool(id, point, soundWord) {
  return addTool(id, point, 'demonstrate', soundWord);
}
async function addTool(id,point,mode='demonstrate',soundWord,modeExplicit=false){
  const title=toolTitle(id);
  if(!props.host||!props.teachingTools||!title)return;
  const boardId = props.boardId;
  const rect=surface.value?.getBoundingClientRect();
  const geometry=canvasMode.value?placeObject(prompts.value,toolSize(id),point&&rect?{x:(point.x-rect.left)/rect.width*100,y:(point.y-rect.top)/rect.height*100}:null):{x:4,y:4,width:65};
  const result=await post('board_prompt',{format:'example',prompt:title,options:[],grade:grade.value,skill:skill.value,goalId:goalId.value,...geometry,teachingTool:{toolId:id,mode,...(modeExplicit ? {modeExplicit} : {}),...(soundWord ? {soundWord} : {}),template:id===ids.labels?'universal-diagram':id===ids.fractions && scaledBoard.value?'free-board':undefined}});
  if(result!==false && props.boardId===boardId){tool.value='Select';const id=result?.artifact?.id;if(id)selection.value=[id];}

}
function usePlanned(a){goalId.value=a.goalId;useGoal();grade.value=String(a.instructionalGrade??track.value?.subject?.school_grade??'');addTool(a.toolId,null,a.mode,undefined,true);}
const tools = ['Select', 'Pen', 'Highlight', 'Eraser'];
const palette=['#16314d','#2563eb','#148474','#dc2626','#7c3aed','#d97706'];
const lastClear=computed(()=>props.events.filter(e=>e.type==='board_clear'&&e.payload.shareId===props.boardId).at(-1));
const restored=computed(()=>props.events.some(e=>e.type==='board_restore'&&e.payload.targetId===lastClear.value?.id));
const shape = ref('freehand'),
  modelType = ref(''),
  parts = ref(4),
  mark = ref(2);
const diagramLabel = (m) =>
  m.type === 'fraction_strip'
    ? m.mark + ' shaded out of ' + m.parts + ' equal parts'
    : 'Number line from 0 to ' + m.parts + ' with a mark at ' + m.mark;

const page = computed(() => teachingPage(props.events, props.boardId)),
  editable = computed(() => props.host || !page.value.locked);
const pages = computed(() =>
  props.events.filter((a) => a.type === 'share' && a.payload.mode === 'whiteboard' && !a.payload.boardId && !!a.payload.screenOverlay===props.overlay)
);
const visible = computed(() => page.value.items.filter((i) => i.visible)),
  strokes = computed(() => visible.value.filter((i) => i.type === 'drawing')),
  prompts = computed(() => visible.value.filter((i) => i.type === 'board_prompt'));
const ownInk = computed(() =>
  page.value.items.filter((i) => i.type === 'drawing' && i.actor === props.actor)
);
const undoItem = computed(() => ownInk.value.filter((i) => i.visible).at(-1));
const redoItem = computed(
  () =>
    ownInk.value
      .filter((i) => !i.visible && i.changedBy === props.actor)
      .sort((a, b) => b.changedAt - a.changedAt)[0]
);
const track = computed(() => props.learningContext?.tracks?.[0]),
  goals = computed(() => track.value?.bundle?.goals || []);
const linkedSubjectId = computed(() => props.learningContext?.planLink?.subjectId ?? track.value?.subject?.id ?? null);
const canEditPlanLink = computed(() => props.linkLearningPlan && (props.learningContext?.planLink?.editable ?? !track.value));
const alternativePlans = computed(() => (props.learningContext?.planChoices || [])
  .filter(option => Number(option.subjectId) !== Number(linkedSubjectId.value)));
watch(linkedSubjectId, () => { choosingPlan.value = false; selectedPlan.value = ''; });
watch(
  () => track.value?.subject?.id,
  () => {
    const t = track.value;
    goalId.value=null;
    grade.value = String(t?.subject?.school_grade ?? '');
    skill.value = t?.subject?.subject_label || '';
  },
  { immediate: true }
);
watch(goals, records => {
  if (goalId.value && !records.some(goal => Number(goal.id) === goalId.value)) {
    goalId.value = null;
    useGoal();
  }
});
function useGoal() {
  skill.value =
    goals.value.find((g) => Number(g.id) === goalId.value)?.title ||
    track.value?.subject?.subject_label ||
    '';
}
const localRatings = reactive({}),
  reviewing = ref(false);
async function rate(item, e) {
  const rating = e.target.value;
  if (!rating) return;
  reviewing.value = true;
  try {
    await props.rateActivity(item.id, rating);
    localRatings[item.id] = rating;
    notify.value = 'Rating added to the session record.';
  } catch (err) {
    e.target.value = '';
    notify.value = err.response?.data?.error?.message || 'Rating could not be saved.';
  } finally {
    reviewing.value = false;
  }
}
const pendingInk = ref([]);
const pageInk = computed(() => pendingInk.value.filter(stroke => stroke.boardId === props.boardId));
const coords = (points) => points.map((p) => p.join(',')).join(' ');
const undoStack=ref([]),redoStack=ref([]);let replaying=false;
const post = async (type,payload) => {
 const boardId = props.boardId;
 notify.value = '';
 const before=page.value.items.find(i=>i.id===payload.targetId);
 const previous=before?{geometry:{...geometryOf(before.payload),layer:before.payload.layer??before.id,locked:!!before.payload.locked,groupId:before.payload.groupId??null},toolEventId:props.events.filter(e=>e.type==='board_tool_action'&&e.payload.targetId===before.id).at(-1)?.id||null}:null;
 try {const result=await props.save(type,{shareId:boardId,...payload},crypto.randomUUID());
 if(props.boardId===boardId&&canvasMode.value&&props.host&&!replaying&&result?.artifact&&['board_prompt','board_move','board_visibility','board_tool_action','drawing'].includes(type)){undoStack.value.push({type,payload,before:previous,event:result.artifact,lastEventId:result.artifact.id});redoStack.value=[];}
 return result;
 }catch(e){if(props.boardId===boardId)notify.value=e.response?.data?.error?.message||'This change could not be saved. Your saved board is preserved.';return false;}
};
const modeFor = item => effectiveToolMode(toolStates[item.id] || item.payload.teachingTool, page.value.collaborateTools);
function cycleMode(item) {
  const available = Object.keys(modes);
  const mode = available[(available.indexOf(modeFor(item)) + 1) % available.length];
  return toolCommand(item, { action: 'mode', mode, revision: item.payload.teachingTool.revision });
}
async function toolCommand(item,command){
  if (toolStates[item.id]) return false;
  try {
    toolStates[item.id] = applyToolAction(toRaw(item.payload.teachingTool), command, {
      host: props.host,
      collaborateTools: page.value.collaborateTools
    });
  } catch (error) {
    if (error.status !== 409) {
      notify.value = error.message;
      return false;
    }
  }
  const result=await post('board_tool_action',{targetId:item.id,...command});
  await nextTick();
  delete toolStates[item.id];
  return result;
}
async function replay(change,redo){
 const item=page.value.items.find(i=>i.id===(change.payload.targetId||change.event.id));
 if(!item)return false;
 replaying=true;
 try{
  if(['board_prompt','drawing'].includes(change.type))return await post('board_visibility',{targetId:item.id,visible:redo,expectedObjectEventId:change.lastEventId});
  if(change.type==='board_visibility')return await post('board_visibility',{targetId:item.id,visible:redo?change.payload.visible:!change.payload.visible,expectedObjectEventId:change.lastEventId});
  if(change.type==='board_move')return await post('board_move',{targetId:item.id,...(redo?change.payload:change.before.geometry),expectedMoveId:change.lastEventId});
  if(change.type==='board_tool_action')return await post('board_tool_action',{targetId:item.id,action:'restoreTool',revision:item.payload.teachingTool.revision,restoreEventId:redo?change.event.id:change.before.toolEventId,expectedEventId:change.lastEventId});
 }finally{replaying=false;}
}
function advanceOwnHistory(change,eventId){
 const target=change.payload.targetId||change.event.id;
 for(const prior of [...undoStack.value,...redoStack.value]){
  if((prior.payload.targetId||prior.event.id)!==target)continue;
  if(['board_prompt','drawing','board_visibility'].includes(prior.type) || prior.type===change.type)prior.lastEventId=eventId;
 }
}
async function undoObject(){if(replaying)return;const c=undoStack.value.at(-1);if(c){const r=await replay(c,false);if(r?.artifact){advanceOwnHistory(c,r.artifact.id);c.lastEventId=r.artifact.id;undoStack.value.pop();redoStack.value.push(c);}}}
async function redoObject(){if(replaying)return;const c=redoStack.value.at(-1);if(c){const r=await replay(c,true);if(r?.artifact){advanceOwnHistory(c,r.artifact.id);c.lastEventId=r.artifact.id;redoStack.value.pop();undoStack.value.push(c);}}}

const openPage = (id) =>
  props.save(
    'share',
    { mode: 'whiteboard', title: props.overlay?'Screen annotations':'Shared whiteboard', boardId: id,...(props.overlay?{screenOverlay:true}:{}) },
    crypto.randomUUID()
  );
const newPage = () =>
  props.save('share', { mode: 'whiteboard', title: props.overlay?'Screen annotations':'Shared whiteboard',...(props.overlay?{screenOverlay:true}:{}) }, crypto.randomUUID());
const visibility = (item, visible) => item && post('board_visibility', { targetId: item.id, visible });
async function clearOwnInk(){if(!props.host)return;for(const item of ownInk.value.filter(i=>i.visible)){if(await visibility(item,false)===false){notify.value='Some ink was not cleared. Retry the saved change before leaving.';return;}}notify.value='Your ink was cleared. Questions and other people’s work are kept. Use Redo to restore your marks.';}
async function clear() {
  if (await post('board_clear', {})) confirmClear.value = false;
}
async function draft() {
  generating.value = true;
  composerError.value = '';
  try {
    const d = await props.generate({
      format: format.value,
      grade: grade.value,
      goalId: goalId.value,
      skill: skill.value,
      parameters: parameters.value
    });
    question.value = d.prompt;
    choices.value = (d.options || []).join('\n');
    notify.value = 'Draft ready for your review.';
  } catch (e) {
    composerError.value = e.response?.data?.error?.message || 'Could not generate this question.';
  } finally {
    generating.value = false;
  }
}
async function presentText() {
  const prompt = textDraft.value.trim();
  if (!prompt) return;
  const boardId = props.boardId;
  const geometry = canvasMode.value
    ? placeObject(prompts.value, { width: 32, height: 15 })
    : { x: 4, y: 5, width: 45 };
  if (await post('board_prompt', { prompt, format: 'example', ...geometry }) && props.boardId === boardId) {
    textDraft.value = '';
    composingText.value = false;
    chooseTool('Select');
  }
}
async function present() {
  const boardId = props.boardId;
  composerError.value = '';
  const options = choices.value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  if (
    format.value === 'choice' &&
    (options.length < 2 || options.length > 6 || new Set(options).size !== options.length)
  ) {
    composerError.value = 'Enter two to six distinct choices.';
    return;
  }
  const n = prompts.value.length % 4;
  if (
    await post('board_prompt', {
      prompt: question.value,
      format: format.value,
      options,
      ...(modelType.value
        ? { model: { type: modelType.value, parts: parts.value, mark: mark.value } }
        : {}),
      grade: grade.value,
      skill: skill.value,
      goalId: goalId.value,
      excerpt: excerpt.value,
      ...(canvasMode.value?placeObject(prompts.value,{width:55,height:30}):{x:4+n*7,y:5+n*10,width:55})
    }) && props.boardId === boardId
  ) {
    question.value = '';
    choices.value = '';
    excerpt.value = null;
    modelType.value = '';
    composing.value = false;
    tool.value = 'Select';
  }
}
let pen = null, eraser = null;
let finishedInkId = 0;
function pt(e) {
  const box = svg.value.getBoundingClientRect();
  return [
    Math.round(1000 * clamp((e.clientX - box.left) / box.width, 0, 1)),
    Math.round(700 * clamp((e.clientY - box.top) / box.height, 0, 1))
  ];
}
function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
function beginInk(e) {
  if (!editable.value || pen || eraser || e.button !== 0) return;
  if (tool.value === 'Eraser') {
    e.preventDefault();
    eraser = {pointerId: e.pointerId, x: e.clientX, y: e.clientY, erased: new Set()};
    svg.value.setPointerCapture?.(e.pointerId);
    eraseInk(e);
    return;
  }
  if (!['Pen', 'Highlight'].includes(tool.value)) return;
  e.preventDefault();
  const origin = pt(e);
  pen = {
    pointerId: e.pointerId, origin, color: ink.value, width: width.value,
    highlight: tool.value === 'Highlight', shape: tool.value === 'Pen' ? shape.value : 'freehand',
    targetId: activePrompt.value || undefined
  };
  svg.value.setPointerCapture?.(e.pointerId);
  line.value = [origin, origin];
}
function moveInk(e) {
  if (eraser?.pointerId === e.pointerId) {
    eraseInk(e);
    return;
  }
  if (pen?.pointerId !== e.pointerId) return;
  const finish = pt(e), start = pen.origin;
  if (pen.shape === 'freehand') {
    const last = line.value.at(-1);
    if (line.value.length < 2000 && (last[0] !== finish[0] || last[1] !== finish[1])) line.value.push(finish);
    return;
  }
  const [x, y] = start, [endX, endY] = finish;
  if (pen.shape === 'line') line.value = [start, finish];
  else if (pen.shape === 'rectangle') line.value = [start, [endX, y], finish, [x, endY], start];
  else {
    const midX = (x + endX) / 2, midY = (y + endY) / 2;
    line.value = Array.from({ length: 49 }, (_, i) => [
      Math.round(midX + (x - midX) * Math.cos((i * Math.PI) / 24)),
      Math.round(midY + (y - midY) * Math.sin((i * Math.PI) / 24))
    ]);
  }
}
function cancelInk(e) {
  const pointerId = pen?.pointerId ?? eraser?.pointerId;
  if (e && pointerId !== e.pointerId) return;
  pen = null;
  eraser = null;
  line.value = [];
  if (pointerId !== undefined && svg.value?.hasPointerCapture?.(pointerId)) {
    svg.value.releasePointerCapture(pointerId);
  }
}
async function endInk(e) {
  if (eraser?.pointerId === e.pointerId) {
    eraseInk(e);
    cancelInk();
    return;
  }
  if (!pen || pen.pointerId !== e.pointerId) return;
  moveInk(e);
  const { color, width, highlight, targetId } = pen;
  const drawing = { points: line.value.slice(), color, width, highlight, targetId };
  const id = ++finishedInkId;
  pendingInk.value.push({ ...drawing, id, boardId: props.boardId });
  cancelInk();
  await post('drawing', drawing);
  await nextTick();
  pendingInk.value = pendingInk.value.filter(stroke => stroke.id !== id);
}
function eraseInk(event) {
  if (!editable.value) return;
  const {x, y, erased} = eraser;
  const dx = event.clientX - x, dy = event.clientY - y;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 2));
  // Pointer capture keeps the gesture active off a stroke. Hit-test the path
  // between events so crossing thin or overlapping strokes works as well.
  for (let step = 1; step <= steps; step++) {
    for (const element of document.elementsFromPoint(x + dx * step / steps, y + dy * step / steps)) {
      if (element.parentElement !== svg.value || !element.classList.contains('erasable')) continue;
      const id = Number(element.dataset.strokeId);
      if (erased.has(id)) continue;
      const stroke = strokes.value.find(item => item.id === id);
      if (!stroke || (!props.host && stroke.actor !== props.actor)) continue;
      erased.add(id);
      void visibility(stroke, false);
    }
  }
  eraser.x = event.clientX;
  eraser.y = event.clientY;
}
const preview = ref(null),groupPreview=ref({});
function cardStyle(item) {
  const p = groupPreview.value[item.id] || (preview.value?.id === item.id ? preview.value : item.payload);
  return {left:p.x+'%',top:p.y+'%',width:p.width+'%',...(p.height!==undefined?{height:p.height+'%'}:{}),...(canvasMode.value?{zIndex:selection.value.includes(item.id)?10000:layerOrder.value.indexOf(item.id)+1}:{})};
}
function moved(item, mode, dx, dy) {
  const {x,y,width:w,height:h}=item.payload;
  const resizedY = Math.min(y, 92);
  return mode==='move'
    ? {x:clamp(x+dx,0,100-w),y:clamp(y+dy,0,h?100-h:94),width:w,...(h?{height:h}:{})}
    : {x,y:resizedY,width:clamp(w+dx,24,100-x),height:clamp((h||25)+dy,8,Math.min(94,100-resizedY))};
}
function keyMove(e, item, mode) {
  const d = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }[e.key];
  if (!d || !props.host || objectLocked(item) || !['BUTTON','ARTICLE'].includes(e.target.tagName)) return;
  if (e.currentTarget.tagName==='ARTICLE' && e.target!==e.currentTarget) return;
  e.preventDefault();
  post('board_move', { targetId: item.id, ...moved(item, mode, ...d) });
}
function beginMove(e, item, mode) {
  const boardId = props.boardId;
  if (!props.host || objectLocked(item) || e.button !== 0) return;
  const el = e.currentTarget,
    b = surface.value.getBoundingClientRect(),
    x = e.clientX,
    y = e.clientY;
  el.setPointerCapture?.(e.pointerId);
  const moving=mode==='move'&&selection.value.includes(item.id)?prompts.value.filter(i=>selection.value.includes(i.id)&&!objectLocked(i)):[item];
  const drag = (ev) => {
    if (ev.pointerId !== e.pointerId || boardId !== props.boardId) return;
    const dx=clamp(100*(ev.clientX-x)/b.width,-Math.min(...moving.map(i=>i.payload.x)),100-Math.max(...moving.map(i=>i.payload.x+i.payload.width)));
    const dy=clamp(100*(ev.clientY-y)/b.height,-Math.min(...moving.map(i=>i.payload.y)),100-Math.max(...moving.map(i=>i.payload.y+(i.payload.height||25))));
    if(mode==='move')groupPreview.value=Object.fromEntries(moving.map(i=>[i.id,moved(i,mode,dx,dy)]));
    preview.value = {
      id: item.id,
      ...moved(item, mode, (100 * (ev.clientX - x)) / b.width, (100 * (ev.clientY - y)) / b.height)
    };
  };
  const finish = async (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    el.removeEventListener('pointerup', finish);
    el.removeEventListener('pointermove', drag);
    el.removeEventListener('lostpointercapture', finish);
    el.removeEventListener('pointercancel', finish);
    if (boardId !== props.boardId) return;
    if (preview.value && ev.type === 'pointerup') {
      drag(ev);
      const {id,...geometry}=preview.value;
      if(mode==='move'){for(const i of moving){if(boardId!==props.boardId||await post('board_move',{targetId:i.id,...groupPreview.value[i.id]})===false)break;}}
      else await post('board_move',{targetId:item.id,...geometry});
      await nextTick();
    }
    if (boardId === props.boardId) {
      preview.value = null;
      groupPreview.value = {};
    }
  };
  el.addEventListener('pointermove', drag);
  el.addEventListener('pointerup', finish);
  el.addEventListener('pointercancel', finish);
  el.addEventListener('lostpointercapture', finish);
}
watch(
  () => page.value.locked,
  () => {
    if (!editable.value) {
      cancelInk();
      tool.value = 'Select';
    }
  }
);
watch(() => props.boardId, () => {
  cancelInk();
  clearSelection();
  composing.value = false;
  composingText.value = false;
  confirmClear.value = false;
  pendingPageLock.value = null;
  activePrompt.value = null;
  notify.value = '';
  undoStack.value = [];
  redoStack.value = [];
  preview.value = null;
  groupPreview.value = {};
  resetPan();
}, { flush: 'sync' });
watch(
  () => visible.value.map((i) => i.id),
  (ids) => {
    if (!ids.includes(activePrompt.value)) activePrompt.value = null;
  }
);

const layerOrder=computed(()=>[...prompts.value].sort((a,b)=>(a.payload.layer??a.id)-(b.payload.layer??b.id)).map(i=>i.id));
const selected=computed(()=>prompts.value.find(i=>i.id===selection.value.at(-1)));

watch(()=>canvasMode.value && props.host && !!(picking.value||(settingsOpen.value&&selected.value)),open=>emit('panel-change',open));
const topLayer=computed(()=>Math.max(0,...prompts.value.map(i=>i.payload.layer??i.id)));
const bottomLayer=computed(()=>Math.min(0,...prompts.value.map(i=>i.payload.layer??i.id)));
const pageIndex=computed(()=>Math.max(0,pages.value.findIndex(p=>p.id===props.boardId)));
function objectActionsStyle(item){
 const p=groupPreview.value[item.id]||(preview.value?.id===item.id?preview.value:item.payload);
 // Keep the selection controls outside the teaching content. Near the top edge,
 // anchor below the object instead of covering its word, axis or hourglass.
 return {left:Math.max(165-p.x*10,Math.min(p.width*5,835-p.x*10))+'px',...(p.y<9?{top:'calc(100% + 8px)',bottom:'auto'}:{})};
}
function selectObject(e,item){if(!canvasMode.value||tool.value!=='Select')return;
 if(e.shiftKey){if(!selection.value.includes(item.id))selection.value.push(item.id);}
 else if(!selection.value.includes(item.id))selection.value=prompts.value.filter(i=>item.payload.groupId?i.payload.groupId===item.payload.groupId:i.id===item.id).map(i=>i.id);
 // Bare canvas content drags the object; pegs, fractions, fields and controls keep their own gestures.
 if(e.target===e.currentTarget || (e.target.tagName==='STRONG' && e.target.parentElement===e.currentTarget))beginMove(e,item,'move');
}
function canvasShortcut(e){
 if(!canvasMode.value || e.defaultPrevented || e.target.closest('input,textarea,select,[contenteditable=true],dialog[open]'))return;
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){
  e.preventDefault();if(props.host){e.shiftKey?redoObject():undoObject();}else if(editable.value){e.shiftKey?visibility(redoItem.value,true):visibility(undoItem.value,false);}return;
 }
 if(e.ctrlKey||e.metaKey||e.altKey)return;
 if(e.key==='Escape'){composing.value=false;composingText.value=false;closePanel();clearSelection();return;}
 if(['Delete','Backspace'].includes(e.key)&&props.host&&selected.value){e.preventDefault();visibility(selected.value,false);return;}
 const next={v:'Select',h:'Hand',p:'Pen',s:'Pen',m:'Highlight',e:'Eraser'}[e.key.toLowerCase()];
 if(next && (editable.value||['Select','Hand'].includes(next))){e.preventDefault();chooseTool(next,e.key.toLowerCase()==='s'?'rectangle':'freehand');}
}
async function stepLayer(item,direction){
 const ordered=[...prompts.value].sort((a,b)=>(a.payload.layer??a.id)-(b.payload.layer??b.id));
 const i=ordered.findIndex(p=>p.id===item.id),other=ordered[i+direction];
 if(!other)return;
 // Integer layers are normalized before stepping so equal legacy layers are deterministic.
 for(let index=0;index<ordered.length;index++){if(await setObject(ordered[index],{layer:index*2})===false)return;}
 await setObject(item,{layer:(i+direction)*2+direction});
}
function showObjectSettings(item) {
  if (!selection.value.includes(item.id)) selection.value = [item.id];
  settingsOpen.value = true;
}
function restoreSize(item) {
  const original = props.events.find(event => event.id === item.id).payload;
  const width = original.width, height = original.height ?? 25;
  return setObject(item, {
    width, height,
    x: Math.min(item.payload.x, 100 - width),
    y: Math.min(item.payload.y, 100 - height)
  });
}
function resetTool(item){const prior=props.events.filter(e=>e.type==='board_tool_action'&&e.payload.targetId===item.id).at(-1);return post('board_tool_action',{targetId:item.id,action:'restoreTool',revision:item.payload.teachingTool.revision,restoreEventId:null,expectedEventId:prior?.id||item.id});}
function setObject(item,patch){return post('board_move',{targetId:item.id,...patch});}
async function duplicate(item){const p=item.payload;return post('board_prompt',{...p,...placeObject(prompts.value,{width:p.width,height:p.height||30}),duplicateOf:item.id});}
async function groupSelection(){const groupId=crypto.randomUUID();for(const id of selection.value){const item=prompts.value.find(i=>i.id===id);if(item)await setObject(item,{groupId});}}
async function ungroupSelection(){for(const item of prompts.value.filter(i=>i.payload.groupId===selected.value?.payload.groupId))await setObject(item,{groupId:null});}
function resetPan() {
  panOffset.value = { x: 0, y: 0 };
}
watch(zoom, resetPan);
function beginPan(e) {
  if (tool.value !== 'Hand' || e.button !== 0) return;
  e.preventDefault();
  const el = viewport.value;
  const { clientX, clientY, pointerId } = e;
  const { scrollLeft, scrollTop } = el;
  const start = panOffset.value;
  el.setPointerCapture?.(pointerId);
  const move = event => {
    if (event.pointerId !== pointerId) return;
    const dx = event.clientX - clientX, dy = event.clientY - clientY;
    const sheetWidth = 1000 * scale.value, sheetHeight = 700 * scale.value;
    const canScrollX = zoom.value > 1 && sheetWidth > el.clientWidth;
    const canScrollY = zoom.value > 1 && sheetHeight > el.clientHeight;
    if (canScrollX) el.scrollLeft = scrollLeft - dx;
    if (canScrollY) el.scrollTop = scrollTop - dy;
    const limitX = el.clientWidth / 2 + sheetWidth / 4;
    const limitY = Math.max(sheetHeight / 2, el.clientHeight - sheetHeight / 2);
    panOffset.value = {
      x: canScrollX ? 0 : clamp(start.x + dx, -limitX, limitX),
      y: canScrollY ? 0 : clamp(start.y + dy, -sheetHeight / 2, limitY)
    };
  };
  const end = event => {
    if (event.pointerId !== pointerId) return;
    el.removeEventListener('pointermove', move);
    for (const type of endings) el.removeEventListener(type, end);
  };
  const endings = ['pointerup', 'pointercancel', 'lostpointercapture'];
  el.addEventListener('pointermove', move);
  for (const type of endings) el.addEventListener(type, end);
}
defineExpose({
  closeControls: () => { picking.value = false; clearSelection(); },
  openText: () => { if (!composingText.value) void toggleComposer('text'); }
});
</script>
<style scoped>
.teaching-board {
  color: #152d49;
}
.board-bar {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: wrap;
  padding: 0.4rem 0;
}
.board-bar label,
.choice {
  display: inline-flex !important;
  flex-direction: row !important;
  align-items: center;
  gap: 0.3rem !important;
  margin: 0 !important;
}
.board-bar select,
.board-bar input {
  width: auto !important;
}
.board-bar button,
.board-bar select,
.question button,
.composer button {
  font: inherit;
  font-size: 0.8rem;
  padding: 0.35rem 0.6rem;
  margin: 0;
  border: 1px solid #cad8df;
  border-radius: 6px;
  color: #19334c;
  background: white;
  cursor: pointer;
}
.board-bar [aria-pressed='true'],
button.accent {
  color: white;
  background: #146c64;
}
.board-status {
  margin-left: auto;
  font-size: 0.8rem;
  color: #155e58;
  font-weight: 650;
}
.sheet-viewport{width:100%;min-width:0;overflow:auto;overscroll-behavior:contain}
.board-view-controls{display:flex;flex-wrap:wrap;gap:.8rem;margin:.4rem 0;font-size:.82rem}
.sheet {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  position: relative;
  isolation: isolate;
  min-height: 340px;
  aspect-ratio: 10/7;
  background-color: #fff;
  background-image: radial-gradient(#d0dee7 1px, transparent 1px);
  background-size: 18px 18px;
  border: 1px solid #cbd9e3;
  border-radius: 10px;
  overflow: auto;
}
.sheet > .ink-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  touch-action: none;
  pointer-events: none;
  z-index: 2;
}
.sheet.inking > .ink-layer {
  pointer-events: auto;
}
.sheet polyline {
  fill: none;
  stroke-linejoin: round;
  stroke-linecap: round;
  pointer-events: none;
}
.sheet .erasable {
  pointer-events: stroke;
  cursor: crosshair;
}
.question {
  box-sizing: border-box;
  position: absolute;
  background: #fffffff7;
  border: 1px solid #a7c6cd;
  border-top: 3px solid #19897f;
  border-radius: 8px;
  padding: 0.6rem;
  display: grid;
  gap: 0.35rem;
  overflow-wrap: anywhere;
  max-height: 94%;
  overflow: auto;
  box-shadow: 0 4px 12px #16314d12;
}
.question{align-content:start;grid-auto-rows:max-content}
.question-top{min-height:34px}
.question.axisCard {background:transparent;box-shadow:none}
.question-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: #28665d;
  font-size: 0.75rem;
}
.question .handle {
  cursor: grab;
  touch-action: none;
  font-size: 0.72rem;
  padding: 0.2rem 0.4rem;
}
.question .resize {
  justify-self: end;
}
.question .choice {
  font-size: 0.85rem;
}
.choice input {
  width: auto !important;
}
.question small {
  color: #185e56;
}
.excerpt {
  max-width: 100%;
  max-height: 170px;
  object-fit: contain;
}
.empty {
  position: absolute;
  inset: 35% 10% auto;
  text-align: center;
  color: #617388;
}
.composer {
  border: 1px solid #c7d7dd;
  border-radius: 10px;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 0.5rem;
  padding: 0.75rem;
  margin: 0.4rem 0;
}
.composer label {
  margin: 0 !important;
}
.composer .wide {
  grid-column: 1/-1;
}
.composer textarea,
.composer input,
.composer select {
  width: 100%;
  box-sizing: border-box;
}
.tools {
  border-top: 1px solid #e5ecf0;
}
.sheet[data-surface='blank'] {
  background-image: none;
}
.sheet[data-surface='lined'] {
  background-image: linear-gradient(#dfe7ec 1px, transparent 1px);
  background-size: 100% 24px;
}
.sheet[data-surface='grid'] {
  background-image:
    linear-gradient(#dae4e9 1px, transparent 1px), linear-gradient(90deg, #dae4e9 1px, transparent 1px);
  background-size: 18px 18px;
}
.math-model {
  display: flex;
  align-items: stretch;
  min-height: 22px;
  margin: 4px 0;
}
.math-model i {
  flex: 1;
  border: 1px solid #416e78;
  background: white;
}
.math-model i.shaded {
  background: #4eb3a6;
}
.number-line {
  display: flex;
  width: 100%;
  justify-content: space-between;
  border-top: 2px solid #294f67;
}
.number-line span {
  border-left: 1px solid #294f67;
  font-size: 0.7rem;
  padding: 0.22rem;
}
.number-line .marked {
  color: white;
  background: #196b60;
}
</style>

<style scoped>
.ink-palette{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.ink-palette>button{width:28px;height:28px;min-width:28px;padding:0;border-radius:50%;border:2px solid white;box-shadow:0 0 0 1px #9badbb}.ink-palette>button[aria-pressed=true]{outline:3px solid #397c83;outline-offset:2px}.ink-palette input[type=color]{width:42px!important;height:32px;padding:2px;min-width:42px}.board-status{border-radius:8px;background:#dcfce7;padding:9px 12px;border:1px solid #6bb99d}.board-status.locked{background:#fff0d2;color:#795016;border-color:#d6b56d}.question-top .remove-item{margin-left:auto;font-size:20px;line-height:1;width:30px;height:30px}.composer{background:#f7fbfc}.composer .wide textarea{font:inherit;min-height:130px;padding:12px;line-height:1.6}.composer label:first-child{font-weight:650}
</style>

<style scoped>.question-top .remove-item{order:3;margin-left:0}.question-top>span{margin-right:auto}</style>

<style scoped src="./canvasEditor.css"/>
