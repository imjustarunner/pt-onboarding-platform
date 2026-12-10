<template>
  <div ref="workspaceRoot" class="hire-workspace" :style="theme">
    <aside class="hire-nav">
      <div class="tenant-brand"><img v-if="agency.logoUrl" :src="agency.logoUrl" :alt="agency.name" /><strong v-else>{{ agency.name }}</strong></div>
      <nav aria-label="Your portal">
        <button :class="{ selected: section === 'home' }" @click="navigate('home')"><Icon name="home" />Home</button>
        <button v-if="onboarding" :class="{ selected: phase === 'pre_hire' && section === 'steps' }" @click="switchPhase('pre_hire')"><Icon />Pre-Hire <span class="nav-check">✓</span></button>
        <button :class="{ selected: section === 'steps' && phase === currentPhase }" @click="switchPhase(currentPhase)"><Icon :name="onboarding ? 'people' : 'document'" />{{ onboarding ? 'Onboarding' : 'Pre-Hire' }}</button>
        <button v-if="onboarding" :class="{ selected: section === 'access' }" @click="navigate('access')"><Icon name="lock" />Accounts &amp; Access</button>
        <button v-if="currentPhase === 'pre_hire'" :class="{ selected: section === 'handbook' }" @click="navigate('handbook')"><Icon name="book" /><span>Workplace handbook<small>Optional reference</small></span></button>
        <button :class="{ selected: section === 'documents' }" @click="navigate('documents')"><Icon />My Documents</button>
        <button :class="{ selected: section === 'messages' }" @click="navigate('messages')"><Icon name="message" />Messages</button>
        <button :class="{ selected: section === 'help' }" @click="navigate('help')"><Icon name="help" />Help</button>
      </nav>
      <div class="nav-bottom"><svg viewBox="0 0 180 65" aria-hidden="true"><path d="m0 60 42-43 20 13L91 0l40 45 18-16 31 31H0" fill="currentColor" opacity=".18"/><path d="m45 36 17-6L91 0l40 45-34-26-8 9-6-11-21 25Z" fill="currentColor" opacity=".2"/></svg><p>{{ config.tagline || 'Your next chapter starts here.' }}</p></div>
    </aside>
    <div class="hire-page">
      <header class="hire-topbar"><div class="portal-identity"><span>{{ agency.name }}</span><PlotlineSignature class="hire-plotline-brand" context="People operations" product="PO" /></div><div class="person"><img v-if="workflow.headshot" :src="fileUrl('pre_hire', 'headshot')" alt="Your headshot" /><span v-else class="avatar">{{ initials }}</span><strong>{{ name }}</strong></div></header>
      <section class="hire-hero" :style="heroStyle">
        <div><p class="eyebrow">{{ phaseLabel }}</p><h1>{{ pageTitle }}</h1><strong v-if="section === 'steps' && !closed">Step {{ stepIndex + 1 }} of {{ steps.length }}</strong><p>{{ heroDescription }}</p></div>
        <p v-if="config.tagline" class="hero-tagline">{{ config.tagline }}</p>
      </section>
      <main v-if="section === 'handbook'" class="documents-page handbook-reference">
        <div class="reference-header"><div class="reference-title"><span class="reference-icon"><Icon name="book" /></span><div><span class="reference-eyebrow">Your workplace, at a glance</span><h2 tabindex="-1" ref="referenceHeading">Workplace handbook</h2><p>Explore policies and find answers at your own pace.</p></div></div><button @click="navigate('steps')"><Icon name="back" />Return to my steps</button></div>
        <div class="reference-note"><span class="reference-badge">Optional reference</span><p>No signature or acknowledgement is needed here. Your pre-hire progress stays the same.</p></div>
        <WorkplaceHandbookPortal :preview="preview" :http="http" :token="token" reference-only @help="navigate('messages')" />
      </main>
      <div v-else-if="section === 'messages'" class="messages-page"><slot name="messages" /></div>
      <div v-else-if="section === 'access'" class="documents-page"><slot name="access" /></div>
      <div v-else-if="section === 'documents'" class="documents-page">
        <div class="card"><h2>Your hire packages</h2><p>Review your submitted information, signed agreements and uploaded files.</p><div class="package-links"><button @click="switchPhase('pre_hire')"><Icon />{{ prehireClosed ? 'View completed pre-hire' : 'View pre-hire progress' }}</button><button v-if="onboarding" @click="switchPhase('onboarding')"><Icon name="people" />View onboarding</button></div></div>
        <slot name="documents" />
      </div>
      <div v-else-if="section === 'help'" class="documents-page"><div class="card"><h2>People Operations is here to help</h2><p>Ask about a document, your account, a meeting, or anything along the way.</p><button class="primary" @click="navigate('messages')"><Icon name="message" />Message People Operations</button></div><div class="card"><h3>Save Your Application Link</h3><p>Need to finish later? Save this link so you can come back and continue your application and complete any remaining pre-hire or onboarding steps. Keep this link private.</p><div class="copy-line"><input :value="portalLink" readonly aria-label="Save Your Application Link" /><button @click="copyLink"><Icon name="copy" />{{ copied ? 'Copied' : 'Copy' }}</button></div></div></div>
      <div v-else class="hire-body" :class="{ overview: section === 'home', 'document-reading': section === 'steps' && (['document', 'resource', 'handbook'].includes(step?.kind) || ['background','job-description','agreement'].includes(step?.key)) }">
        <aside v-if="section === 'steps'" class="step-sidebar card">
          <h2>{{ phaseLabel }} progress</h2><progress :value="progress.percent" max="100" :aria-label="`${phaseLabel} completion`" /><div class="progress-caption"><span>{{ progress.completed }} of {{ progress.total }} required items</span><strong>{{ progress.percent }}%</strong></div>
          <ol class="steps"><li v-for="(item, i) in steps" :key="item.key"><button :class="{ current: item.key === selectedKey, complete: employeeStepComplete(item) }" :aria-current="item.key === selectedKey ? 'step' : undefined" @click="select(item)"><span class="step-dot"><Icon v-if="employeeStepComplete(item)" name="check" /><span v-else>{{ i + 1 }}</span></span><span>{{ item.title }}<small v-if="awaitingSupervisor(item)">Awaiting supervisor</small><small v-else-if="item.required === false && item.kind !== 'review'">Optional</small></span></button></li></ol>
          <button v-if="onboarding && phase === 'onboarding'" class="archive-link" @click="switchPhase('pre_hire')"><Icon name="back" /><span><strong>Back to Pre-Hire</strong><small>View your completed information and documents.</small></span></button>
          <button v-else-if="onboarding" class="archive-link" @click="switchPhase('onboarding')"><Icon name="arrow" />Return to onboarding</button>
        </aside>
        <main class="hire-main" aria-live="polite">
          <div v-if="closed" class="notice review-notice"><Icon name="clock" /><div><strong>{{ phase === 'pre_hire' ? 'Pre-hire complete' : 'Onboarding submitted' }} · {{ phase === 'pre_hire' && onboarding ? 'Retained package' : awaitingSupervisorCount ? 'Awaiting supervisor signature' : 'Waiting for review' }}</strong><p>{{ phase === 'pre_hire' ? 'Your submitted information remains available below. People Operations will start onboarding when your review is complete.' : awaitingSupervisorCount ? 'Your part is complete and submitted to People Operations. Your supervisor still needs to countersign the supervision agreement. You do not need to sign again. Final approval and account activation wait for that signature. Your recorded onboarding time has been submitted for payroll review.' : 'Your package is ready for People Operations. Your onboarding time has been recorded. Payroll will review it before accepting and applying it. Staff will activate your account after review.' }}</p></div></div>
          <template v-if="section === 'home'">
            <div v-if="onboarding" class="card"><slot name="access" /></div>
            <div class="card overview-progress"><div><h2>Your {{ phaseLabel.toLowerCase() }} progress</h2><p>{{ progress.completed }} of {{ progress.total }} required items complete</p><progress :value="progress.percent" max="100" /></div><strong>{{ progress.percent }}%</strong><button class="primary" @click="navigate('steps')">{{ closed ? 'View your package' : 'Continue your steps' }}<Icon name="arrow" /></button></div>
            <div class="overview-grid"><div class="card"><div class="card-heading"><Icon name="people" /><h2>{{ name }}</h2></div><img v-if="workflow.headshot" class="profile-photo" :src="fileUrl('pre_hire', 'headshot')" alt="Your professional headshot" /><p>{{ candidate.appliedRole || 'Your employment journey' }}</p><dl><template v-if="workflow.assignedOffice"><dt>Assigned office</dt><dd>{{ workflow.assignedOffice }}</dd></template><dt>{{ candidate.workEmail ? 'Work username' : 'Preferred work email' }}</dt><dd>{{ candidate.workEmail || workflow.preferredWorkEmail || 'Choose during pre-hire' }}</dd><template v-if="onboarding"><dt>Supervisor</dt><dd>{{ workflow.supervisor?.name || 'People Operations will confirm your supervisor' }}</dd></template></dl></div><div class="card"><div class="card-heading"><Icon name="link" /><h2>Save Your Application Link</h2></div><p>Need to finish later? Save this link so you can come back and continue your application and complete any remaining pre-hire or onboarding steps. Keep this link private.</p><div class="copy-line"><input :value="portalLink" readonly aria-label="Save Your Application Link" /><button @click="copyLink"><Icon name="copy" />{{ copied ? 'Copied' : 'Copy' }}</button></div></div></div>
            <div class="card"><h2>Your step-by-step checklist</h2><div v-for="item in steps.filter(s => s.kind !== 'review')" :key="item.key" class="checklist-row"><span class="check-circle" :class="{ done: employeeStepComplete(item) }"><Icon :name="employeeStepComplete(item) ? 'check' : iconFor(item)" /></span><div><strong>{{ item.title }}</strong><small>{{ item.staffOverride ? 'Staff exception recorded' : awaitingSupervisor(item) ? 'Your signature is saved; awaiting supervisor signature' : item.complete ? 'Completed and saved' : item.required === false ? 'Optional' : 'Required' }}</small></div><span class="badge" :class="{ done: employeeStepComplete(item) }">{{ item.staffOverride ? 'Staff exception' : awaitingSupervisor(item) ? 'Awaiting supervisor' : item.complete ? 'Complete' : 'To do' }}</span><button :aria-label="`View ${item.title}`" @click="select(item); navigate('steps')">View</button></div></div>
          </template>
          <template v-else-if="step">
            <div ref="stepHeading" tabindex="-1" class="card current-heading"><span class="large-icon"><Icon :name="iconFor(step)" /></span><div><h2>{{ step.title }}</h2><p>{{ step.staffOverride ? 'People Operations recorded an exception for this step.' : step.instructions || (awaitingSupervisor(step) ? 'Your signature is saved. Continue your remaining steps and submit your part while your supervisor countersigns.' : closed ? 'Your retained submission' : step.complete ? 'Completed and saved to your hire record.' : 'Complete this item, then continue to your next step.') }}</p></div><span v-if="step.complete" class="badge done">{{ step.staffOverride ? 'Staff exception' : 'Completed' }}</span></div>
            <p v-if="error" class="notice error" role="alert">{{ error }}</p><p v-if="savedMessage" class="notice success" role="status">{{ savedMessage }}</p>
            <div v-if="step.staffOverride" class="card notice"><h3>Staff exception recorded</h3><p>{{ step.staffOverride.reason }}</p><p>{{ step.staffOverride.actorName }} recorded this exception on {{ new Date(step.staffOverride.at).toLocaleString() }}. You can continue with your remaining steps. Your original document and signature status are retained.</p></div>
            <div v-else-if="step.kind === 'profile'" class="card">
              <p>This information is collected for individuals under consideration with {{ agency.name }}. People Operations will review your submission. Submitting does not guarantee employment or finalize an offer.</p>
              <form @submit.prevent="saveProfile(true)">
                <fieldset :disabled="closed || busy || preview">
                  <div class="profile-grid">
                    <div v-for="field in workflow.profileFields" :key="field.key" class="profile-field" :class="{ wide: field.type === 'textarea' || field.type === 'credentials' }">
                      <template v-if="field.key === 'provider_credential'">
                        <h3>{{ field.label }}</h3>
                        <template v-if="workflow.agreementCredential">
                          <p>From your employment agreement <strong>{{ workflow.agreementCredential }}</strong></p>
                          <fieldset class="credential-confirmation">
                            <legend>Confirm these credentials</legend>
                            <label><input type="radio" v-model="credentialAction" value="confirm" @change="profile.provider_credential = workflow.agreementCredential" /> These are current</label>
                            <label><input type="radio" v-model="credentialAction" value="update" /> I need to update them</label>
                          </fieldset>
                        </template>
                        <CredentialPicker v-if="!workflow.agreementCredential || credentialAction === 'update'" v-model="profile[field.key]" :disabled="closed || busy || preview" />
                        <p v-if="workflow.agreementCredential && credentialAction === 'update'" class="field-hint">People Operations will review changes against your agreement.</p>
                      </template>
                      <template v-else>
                        <label :for="`profile-${field.key}`">{{ field.label }}<span v-if="field.required"> *</span></label>
                        <textarea v-if="field.type === 'textarea'" :id="`profile-${field.key}`" v-model="profile[field.key]" rows="3" />
                        <input v-else :id="`profile-${field.key}`" v-model="profile[field.key]" :type="field.type === 'phone' ? 'tel' : field.type" :required="field.required" />
                        <small v-if="field.key === 'preferred_signature_name'">This prefills the typed signature box. You’ll still confirm each signature.</small>
                      </template>
                    </div>
                  </div>
                  <div v-if="!closed" class="form-actions"><button type="button" @click="saveProfile(false)">Save for later</button><button class="primary">{{ busy ? 'Saving…' : 'Save information' }}</button></div>
                </fieldset>
              </form>
              <div v-if="workflow.resume" class="upload-card"><h3>Your application resume</h3><p>Your resume is already saved with your application.</p><a :href="workflow.resume.documentId ? `${http.defaults.baseURL}/prehire-portal/${token}/submissions/files/${workflow.resume.documentId}` : fileUrl('pre_hire','resume')" target="_blank" rel="noopener">{{ workflow.resume.name || 'View uploaded resume' }}</a></div>
            </div>
            <div v-else-if="step.kind === 'headshot'" class="card"><h3>A face to go with your name</h3><p>Add a professional headshot for your profile and your organization’s team materials. Choose one JPEG, PNG or WebP image, up to 10 MB.</p><img v-if="workflow.headshot" class="headshot-preview" :src="fileUrl('pre_hire','headshot')" alt="Your professional headshot" /><label v-if="!closed" class="upload-card"><Icon name="camera" /><span>{{ workflow.headshot ? 'Replace your headshot' : 'Upload your professional headshot' }}</span><input type="file" accept="image/jpeg,image/png,image/webp" :disabled="busy" @change="upload('headshot', $event)" /></label></div>
            <div v-else-if="preview && step.kind === 'work-email'" class="card"><h3>Your work username</h3><p>Choose an available username to reserve it for your account.</p></div>
            <div v-else-if="step.kind === 'work-email' && data.hireAccountMode !== 'group_password' && !workflow.groupEmailSetup?.pending" class="card"><h3>Your work username</h3><template v-if="candidate.workEmail"><p>{{ candidate.workEmail }}</p><p>Your username is reserved. Contact People Operations if it needs to change.</p></template><template v-else><p>Choose a suggested address or enter a custom one during pre-hire. This reserves your username so People Operations can prepare your accounts. It does not create a Google Workspace account or change your sign-in access.</p><form @submit.prevent="save('work-email', { email: preferredEmail })"><HireWorkEmailPicker v-model="preferredEmail" :choices="emailChoices" :domain="emailDomain" :disabled="!usernameEditable || busy" /><button v-if="usernameEditable" class="primary" :disabled="busy">Save my username</button></form></template></div>
            <div v-else-if="['handbook','link','video','meeting','acknowledgement','upload'].includes(step.kind)" class="card resource-step" :inert="preview">
              <template v-if="step.kind === 'handbook' || step.url">
                <div v-if="step.kind === 'handbook' && !closed && !step.complete && handbookAvailable" class="handbook-acknowledgement">
                  <h3>Complete your handbook acknowledgement</h3>
                  <p>After reviewing the handbook below, confirm that you have read it and sign to save this step.</p>
                  <label class="check-label"><input v-model="acknowledged" type="checkbox" />I have reviewed the workplace handbook and the policies that apply to my role.</label>
                  <AdaptiveSignatureCapture v-model="signature" title="Your handbook acknowledgement" :signer-name="name" />
                  <button class="primary" :disabled="busy || !acknowledged || !signature" @click="save(step.key, { acknowledged, signatureData: signature, handbookVersionId })">{{ busy ? 'Saving…' : 'Sign acknowledgement' }}</button>
                </div>
                <WorkplaceHandbookPortal v-if="step.kind === 'handbook'" :key="`${phase}:${step.key}`" :http="http" :token="token" @help="navigate('messages')" @available="handbookAvailable = $event" @version="handbookVersionId = $event" />
                <template v-else-if="step.kind === 'meeting'"><div class="meeting-person"><Icon name="people" /><div><strong>{{ step.title }}</strong><p>{{ workflow.supervisor?.name }}</p></div></div><a class="primary button" :href="step.url" target="_blank" rel="noopener">Open meeting scheduler<Icon name="calendar" /></a><p>After booking, enter the date and time from your confirmation.</p><label>Confirmed meeting time<input v-model="scheduledAt" type="datetime-local" :disabled="closed || step.complete" /></label></template>
                <template v-else-if="step.kind === 'upload'"><a class="primary button" :href="step.url" target="_blank" rel="noopener">Download blank form<Icon name="document" /></a><p>Complete the form, then upload your completed copy.</p><a v-if="step.complete" :href="fileUrl(phase, step.key)" target="_blank" rel="noopener">View submitted file</a><input v-if="!closed && !step.complete" type="file" accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp" :disabled="busy" @change="upload(step.key, $event)" /></template>
                <video v-else-if="step.kind === 'video' && /\.(mp4|webm)(\?|$)/i.test(step.url)" controls preload="metadata" :src="step.url" @play="$emit('media', true)" @pause="$emit('media', false)" @ended="$emit('media', false)" />
                <iframe v-else-if="embedUrl(step.url)" class="resource-frame" :src="embedUrl(step.url)" :title="step.title" allow="fullscreen" referrerpolicy="strict-origin" @load="registerMediaFrame" />
                <a v-else class="button" :href="step.url" target="_blank" rel="noopener">Open {{ step.title }}<Icon name="arrow" /></a>
                <template v-if="!['upload', 'handbook'].includes(step.kind) && !closed && !step.complete"><label class="check-label"><input v-model="acknowledged" type="checkbox" />{{ step.kind === 'meeting' ? 'I have booked this meeting.' : step.kind === 'video' ? 'I have watched this video.' : 'I have reviewed this information.' }}</label><AdaptiveSignatureCapture v-if="needsSignature" v-model="signature" title="Your acknowledgement" :signer-name="name" /><button class="primary" :disabled="busy || !acknowledged || (needsSignature && !signature)" @click="save(step.key, { acknowledged, signatureData: signature, scheduledAt, ...(step.kind === 'handbook' ? { handbookVersionId } : {}) })">{{ busy ? 'Saving…' : needsSignature ? 'Sign acknowledgement' : 'Save completion' }}</button></template>
                <p v-if="step.submission?.scheduledAt">Scheduled for {{ new Date(step.submission.scheduledAt).toLocaleString() }}</p><a v-if="step.submission?.receiptPath" :href="fileUrl(phase,step.key)" target="_blank" rel="noopener">View signed acknowledgement</a>
              </template><div v-else class="notice"><Icon name="clock" /><p>People Operations needs to attach this resource. Message the team so they can help you continue.</p></div>
            </div>
            <div v-else-if="step.kind === 'fingerprinting'" class="card">
              <template v-if="step.guide?.html">
                <p v-if="step.instructions">{{ step.instructions }}</p>
                <HireFingerprintingGuide :html="step.guide.html" :http="http" :token="token" :agency-id="agency.id" :preview="preview" />
                <template v-if="!closed && !preview && !step.complete">
                  <label class="check-label"><input v-model="acknowledged" type="checkbox" />I completed my fingerprinting appointment, notified Rachel Finch, and sent her any confirmation I received.</label>
                  <button class="primary" :disabled="busy || !acknowledged" @click="save(step.key, { acknowledged, guideRevision: step.guide.revision })">Save completion</button>
                </template>
              </template>
              <p v-else>Message People Operations for help opening the fingerprinting instructions.</p>
            </div>
            <DocumentLearningCatalog v-else-if="step.kind === 'guide-training'" :key="step.key" :agency-id="agency.id" :document-key="step.documentKey" mode="onboarding" :http="http" :api-base="`/prehire-portal/${token}/document-learning`" @completed="emit('reload')" @handbook-link="openGuideHandbook" />
            <div v-else-if="step.kind === 'school-availability'" class="card"><HireSchoolAvailability :key="step.key" :step="step" :busy="busy" :readonly="closed" @save="save(step.key,$event)" /></div>
            <div v-else-if="step.kind === 'user-setup'" class="card"><HireUserSetup :key="step.key" :step="step" :busy="busy" :readonly="closed" @save="save(step.key,$event)" /></div>
            <div v-else-if="step.kind === 'staff-communications'" class="card"><StaffCommunicationChoices :initial="step.communicationChoices" :agency-id="agency.id" external-save :busy="busy" :readonly="closed" @save="save(step.key,$event)" /><HireStaffEnrollments :http="http" :token="token" /></div>
            <div v-else-if="step.kind === 'clinical-profile'" class="card"><HireClinicalProfile :step="step" :busy="busy" :readonly="closed" @save="save(step.key, $event)" /></div>
            <div v-else-if="step.kind === 'supervision-assignment'" class="card"><h3>{{step.title}}</h3><p>{{step.instructions}}</p><button type="button" @click="emit('reload')">Check supervisor assignment</button></div>
            <SupervisionAgreementCard v-else-if="step.kind === 'supervision-agreement'" :agreement="step.agreement" :http="http" :base-url="`/prehire-portal/${token}/supervision-agreements`" @signed="emit('reload')" @refresh="emit('reload')" />
            <div v-else-if="preview && ['document', 'task'].includes(step.kind)" class="card"><slot name="preview-document" :step="step" /></div>
            <div v-else-if="step.kind === 'task' && step.task.taskType === 'training'" class="card embedded-training"><iframe :key="step.key" :src="`/pre-hire/${token}/module/${step.task.referenceId}?embedded=1`" :title="step.title" /></div>
            <div v-else-if="step.kind === 'task' && step.task.taskType === 'intake_form'" class="card"><iframe v-if="intakeUrl(step.task)" class="resource-frame" :src="intakeUrl(step.task)" :title="step.title" /><button v-if="!closed && !step.complete" class="primary" @click="$emit('complete-task', step.task)">Check form submission</button></div>
            <div v-else-if="step.kind === 'task'" class="card"><p>{{ step.task.description }}</p><button class="primary" :disabled="closed && !step.complete" @click="step.task.taskType === 'custom' ? $emit('complete-task', step.task) : $emit('document', step.task)"><Icon />{{ step.complete ? 'View saved document' : step.task.taskType === 'custom' ? 'Mark complete' : step.task.actionType === 'review' ? 'Open and acknowledge' : 'Open, review and sign' }}</button></div>
            <div v-else-if="step.kind === 'review'" class="card"><h2>{{ closed ? 'Your completed package' : 'Review your checklist' }}</h2><p>{{ closed ? 'Your submissions are retained in My Documents and your employee library.' : 'Make sure the information you provided is complete and accurate before submitting to People Operations.' }}</p><div v-for="item in steps.filter(s => s.kind !== 'review')" :key="item.key" class="checklist-row"><Icon :name="employeeStepComplete(item) ? 'check' : 'clock'" /><strong>{{ item.title }}</strong><span class="badge" :class="{ done: employeeStepComplete(item) }">{{ awaitingSupervisor(item) ? 'Awaiting supervisor' : item.complete ? 'Complete' : item.required === false ? 'Optional' : 'To do' }}</span><button @click="select(item)">View</button></div><template v-if="!closed"><label class="check-label"><input v-model="certified" type="checkbox" />I confirm that my information is complete and accurate.</label><button class="primary" :disabled="!certified || !progress.allDone" @click="$emit('submit')">Submit {{ phaseLabel.toLowerCase() }} for review<Icon name="arrow" /></button></template></div>
            <div v-else-if="step.kind === 'unavailable'" class="card"><p>{{ step.instructions }}</p><button @click="navigate('messages')">Message People Operations</button></div>
            <slot v-else :name="step.kind" :step="step" :closed="closed || preview" />
            <div class="step-actions"><button :disabled="stepIndex === 0" @click="select(steps[stepIndex-1])"><Icon name="back" />Back</button><span>{{ stepIndex + 1 }} / {{ steps.length }}</span><button v-if="stepIndex < steps.length - 1" class="primary" @click="select(steps[stepIndex+1])">{{ step.complete || closed ? 'Continue' : 'Next step' }}<Icon name="arrow" /></button></div>
          </template>
        </main>
        <aside class="support-rail">
          <div class="card status-card"><h2>{{ phaseLabel }} status</h2><div class="status-title"><Icon :name="closed ? 'clock' : 'people'" /><strong>{{ closed ? (phase === 'pre_hire' && onboarding ? 'Completed' : awaitingSupervisorCount ? 'Awaiting supervisor signature' : 'Waiting for review') : 'In progress' }}</strong></div><p>{{ closed ? 'Your information is saved. You can return here to review it at any time.' : 'Follow your steps at your own pace. Your saved progress stays with you.' }}</p><dl v-if="onboarding"><dt>Supervisor</dt><dd>{{ workflow.supervisor?.name || 'To be confirmed' }}</dd><dt>Your login</dt><dd>{{ candidate.workEmail || 'To be confirmed' }}</dd></dl></div>
          <div v-if="phase === 'onboarding' && workflow.supervisor?.name" class="card"><img v-if="workflow.supervisor.photoPath" class="profile-photo" :src="supervisorPhotoUrl" :alt="workflow.supervisor.name" /><h2>Your supervisor</h2><strong>{{ workflow.supervisor.name }}</strong><p>Your supervisor provides clinical guidance and reviews and approves your notes. Your meeting schedule will be confirmed based on your caseload.</p></div>
          <div v-if="phase === 'onboarding' && workflow.onboardingContact" class="card"><img v-if="workflow.onboardingContact.photoPath" class="profile-photo" :src="onboardingContactPhotoUrl" :alt="workflow.onboardingContact.name" /><h2>Your onboarding contact</h2><strong>{{ workflow.onboardingContact.name }}</strong><p>{{ workflow.onboardingContact.title }}</p><p>Contact {{ workflow.onboardingContact.name }} for help getting started with TherapyNotes and questions about the clinical workflow.</p><a :href="`mailto:${workflow.onboardingContact.email}`">{{ workflow.onboardingContact.email }}</a></div>
          <div v-if="phase === 'onboarding'" class="card"><div class="card-heading"><Icon name="clock" /><h2>Your onboarding time</h2></div><slot name="time" /></div>
          <div class="card"><div class="card-heading"><Icon name="help" /><h2>Need help?</h2></div><p>Your People Operations team is here to support you through every step.</p><button class="primary" @click="navigate('messages')"><Icon name="mail" />Contact People Operations</button></div>
          <div class="welcome-card" :style="heroStyle"><p>{{ config.tagline || 'A new beginning. A place to make a difference.' }}</p><img v-if="agency.logoUrl" :src="agency.logoUrl" :alt="agency.name" /><strong v-else>{{ agency.name }}</strong></div>
        </aside>
      </div>
      <footer>© {{ new Date().getFullYear() }} {{ agency.name }}.<button @click="navigate('help')">Contact &amp; help</button></footer>
    </div>
  </div>
</template>

<script setup>
import '../../styles/brandTypography.css';
import {employeeStepComplete,awaitingSupervisor} from '../../utils/hireOnboardingProgress.js';
import PlotlineSignature from '../plotline/PlotlineSignature.vue';
import HireFingerprintingGuide from './HireFingerprintingGuide.vue';
import HireWorkEmailPicker from './HireWorkEmailPicker.vue';
import DocumentLearningCatalog from '../training/DocumentLearningCatalog.vue';
import { computed, ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import Icon from './HirePortalIcon.vue';
import HireClinicalProfile from './HireClinicalProfile.vue';
import HireStaffEnrollments from './HireStaffEnrollments.vue';
import HireUserSetup from './HireUserSetup.vue';
import HireSchoolAvailability from './HireSchoolAvailability.vue';
import CredentialPicker from '../CredentialPicker.vue';
import WorkplaceHandbookPortal from '../handbook/WorkplaceHandbookPortal.vue';
import StaffCommunicationChoices from '../communications/StaffCommunicationChoices.vue';
import SupervisionAgreementCard from '../supervision/SupervisionAgreementCard.vue';
import AdaptiveSignatureCapture from '../adaptive-intake/AdaptiveSignatureCapture.vue';
import { buildFormUrl } from '../../utils/publicIntakeUrl.js';
const props = defineProps({ data: { type: Object, required: true }, token: { type: String, required: true }, http: { type: Object, required: true }, preview: Boolean });
defineExpose({ navigateToSteps: () => navigate('steps') });
const emit = defineEmits(['phase', 'section', 'reload', 'document', 'complete-task', 'submit', 'media']);
const candidate = computed(() => props.data.candidate || {});
const agency = computed(() => props.data.agency || {});
const workflow = computed(() => props.data.workflow || {});
const config = computed(() => workflow.value.config || {});
const onboarding = computed(() => candidate.value.status === 'ONBOARDING');
const currentPhase = computed(() => onboarding.value ? 'onboarding' : 'pre_hire');
const phase = ref(currentPhase.value);
const section = ref('home');
const selectedKey = ref('');
const prehireClosed = computed(() => !!props.data.journey?.prehireCompletedAt || ['PREHIRE_REVIEW','ONBOARDING'].includes(candidate.value.status));
const closed = computed(() => phase.value === 'pre_hire' ? prehireClosed.value : !!props.data.journey?.onboardingCompletedAt);
const usernameEditable=computed(()=>!candidate.value.workEmail && !props.data.journey?.onboardingCompletedAt
  && ['PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW','ONBOARDING'].includes(candidate.value.status));
const workspaceRoot = ref(null), stepHeading = ref(null), referenceHeading = ref(null);
const steps = computed(() => (workflow.value.steps?.[phase.value] || []).filter(s => phase.value !== 'pre_hire' || s.kind !== 'handbook'));
const progress = computed(() => workflow.value.progress?.[phase.value] || { total: 0, completed: 0, percent: 0 });
const awaitingSupervisorCount = computed(() => phase.value === 'onboarding' ? steps.value.filter(awaitingSupervisor).length : 0);
const stepIndex = computed(() => Math.max(0, steps.value.findIndex(s => s.key === selectedKey.value)));
const step = computed(() => steps.value[stepIndex.value]);
const phaseLabel = computed(() => phase.value === 'pre_hire' ? 'Pre-Hire' : 'Onboarding');
const name = computed(() => `${candidate.value.firstName || ''} ${candidate.value.lastName || ''}`.trim());
const initials = computed(() => `${candidate.value.firstName?.[0] || ''}${candidate.value.lastName?.[0] || ''}`);
const pageTitle = computed(() => section.value === 'steps' ? step.value?.title || phaseLabel.value : ({ handbook: 'Workplace handbook', access: 'Accounts & Access', documents: 'My Documents', messages: 'Messages', help: 'How can we help?' }[section.value] || (closed.value ? (phase.value === 'onboarding' && awaitingSupervisorCount.value ? 'Your part is complete' : `${phaseLabel.value} submitted`) : `Welcome, ${candidate.value.firstName}!`)));
const heroDescription = computed(() => section.value === 'home' ? `Your next steps with ${agency.value.name}. Everything you need, one step at a time.` : section.value === 'steps' ? `Your ${phaseLabel.value.toLowerCase()} information and progress, all in one place.` : section.value === 'handbook' ? 'A place to explore how we work and what to expect.' : 'Stay connected. Get answers. Move forward together.');
const brandColor = computed(() => /^#[0-9a-f]{3,8}$/i.test(agency.value.primaryColor || '') ? agency.value.primaryColor : '#243b53');
const theme = computed(() => ({ '--hire-brand': brandColor.value, '--font-header': '"Plotline Inter", Inter, system-ui, sans-serif', '--font-body': '"Plotline Inter", Inter, system-ui, sans-serif', fontFamily: agency.value.fontFamily || '"Plotline Inter", Inter, system-ui, sans-serif' }));
function staffPhotoUrl(path) { return path ? (/^https?:\/\//i.test(path) ? path : `/uploads/${String(path).replace(/^\/?uploads\//, '').replace(/^\//, '')}`) : ''; }
const supervisorPhotoUrl = computed(() => staffPhotoUrl(workflow.value.supervisor?.photoPath));
const onboardingContactPhotoUrl = computed(() => staffPhotoUrl(workflow.value.onboardingContact?.photoPath));
const heroStyle = computed(() => ({ backgroundImage: `linear-gradient(105deg, #14263be8, #233c52a6), url("${(config.value.bannerUrl || '/assets/kimi/mountains.png').replace(/["\\\n\r]/g, '')}")` }));
const portalLink = computed(() => props.data.portalLink || `${window.location.origin}/pre-hire/${props.token}`);
const copied = ref(false), busy = ref(false), error = ref(''), savedMessage = ref(''), acknowledged = ref(false), signature = ref(''), scheduledAt = ref(''), certified = ref(false);
const profile = ref({ ...workflow.value.profile });
const credentialAction = ref('');
watch(() => ({ value: workflow.value.profile?.provider_credential, agreement: workflow.value.agreementCredential, complete: workflow.value.steps?.pre_hire?.find(step => step.key === 'profile')?.complete }), ({ value, agreement, complete }) => {
  credentialAction.value = !agreement ? '' : complete ? (value === agreement ? 'confirm' : 'update') : value && value !== agreement ? 'update' : '';
}, { immediate: true });
const preferredEmail = ref(workflow.value.preferredWorkEmail || '');
const emailChoices = ref([]), emailDomain = ref('');
watch(() => step.value?.kind, async kind => {
  if (props.preview || kind !== 'work-email' || props.data.hireAccountMode === 'group_password' || !usernameEditable.value) return;
  try { const { data } = await props.http.get(`/prehire-portal/${props.token}/account/suggestions`); emailChoices.value = data.suggestions || []; emailDomain.value = data.domain || ''; }
  catch { error.value = 'Work email choices could not be loaded. Please retry.'; }
}, { immediate: true });
const needsSignature = computed(() => step.value?.kind === 'acknowledgement' || (step.value?.kind === 'handbook' && phase.value === 'onboarding'));
const handbookAvailable = ref(false);
const handbookVersionId = ref(null);
watch(currentPhase, (value) => { phase.value = value; selectedKey.value = ''; if (value === 'onboarding' && section.value === 'handbook') section.value = 'steps'; });
watch(() => workflow.value.profile, (value, previous) => { if (!busy.value && JSON.stringify(profile.value) === JSON.stringify(previous || {})) profile.value = { ...value }; });
watch(() => step.value?.key, () => { emit('media', false); error.value = ''; savedMessage.value = ''; acknowledged.value = false; signature.value = ''; scheduledAt.value = ''; emit('section', section.value, step.value); });
function focusCurrentContent() { nextTick(() => { const heading = section.value === 'handbook' ? referenceHeading.value : stepHeading.value; const target = (section.value === 'handbook' ? workspaceRoot.value?.querySelector('.handbook-reference') : heading) || workspaceRoot.value?.querySelector('.hire-hero'); target?.scrollIntoView?.({ block: 'start', behavior: 'instant' }); heading?.focus({preventScroll:true}); }); }
function navigate(value) { emit('media', false); section.value = value; emit('section', value, step.value); focusCurrentContent(); }
function select(item) { if (!item) return; selectedKey.value = item.key; focusCurrentContent(); }
function switchPhase(value) { phase.value = value; selectedKey.value = steps.value.find(s => !employeeStepComplete(s))?.key || steps.value[0]?.key || ''; emit('phase', value); navigate('steps'); }
function openGuideHandbook(hash) { if (hash) window.history.replaceState(window.history.state, '', '#' + hash); if (currentPhase.value === 'pre_hire') navigate('handbook'); else { if (phase.value !== 'onboarding') switchPhase('onboarding'); select(steps.value.find(s => s.kind === 'handbook')); } }
function iconFor(item) { return ({ background: 'lock', 'job-description': 'document', 'work-email': 'mail', profile: 'people', 'clinical-profile': 'people', headshot: 'camera', handbook: 'book', account: 'lock', 'school-availability': 'calendar', meeting: 'calendar', video: 'video', upload: 'upload', link: 'link', fingerprinting: 'book', review: 'check' })[item.kind] || (item.task?.taskType === 'training' ? 'video' : 'document'); }
function fileUrl(p, key) { return `${props.http.defaults.baseURL}/prehire-portal/${encodeURIComponent(props.token)}/workflow/${p}/${encodeURIComponent(key)}/file${key === 'headshot' ? `?v=${encodeURIComponent(workflow.value.headshot?.version || '')}` : ''}`; }
function intakeUrl(task) { const t = task.metadata?.intakeLinkPublicKey || task.metadata?.intakeToken || task.metadata?.intakeLinkToken; return t ? buildFormUrl(t, task.metadata?.formType || task.metadata?.form_type) : task.metadata?.formUrl || ''; }
function embedUrl(raw) {
  try { const u = new URL(raw); if (u.protocol !== 'https:') return '';
    if (u.hostname === 'drive.google.com') { const id = u.pathname.match(/\/d\/([^/]+)/)?.[1] || u.searchParams.get('id'); return id ? `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview` : ''; }
    if (u.hostname === 'docs.google.com') return raw.replace(/\/edit.*$/, '/preview');
    if (['www.youtube.com','youtube.com','youtu.be'].includes(u.hostname)) { const id = u.hostname === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v') || u.pathname.split('/embed/')[1]; return /^[\w-]{11}$/.test(id || '') ? `https://www.youtube-nocookie.com/embed/${id}?enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}` : ''; }
    if (['vimeo.com','www.vimeo.com','player.vimeo.com'].includes(u.hostname)) { const id = u.pathname.match(/\d+/)?.[0]; return id ? `https://player.vimeo.com/video/${id}?api=1&dnt=1` : ''; }
    return /\.pdf($|\?)/i.test(raw) ? raw : '';
  } catch { return ''; }
}
async function copyLink() { try { await navigator.clipboard.writeText(portalLink.value); copied.value = true; } catch { error.value = 'Select and copy your personal link from the field.'; } }
async function save(key, body) { if (props.preview) return; busy.value = true; error.value = ''; savedMessage.value = ''; try { await props.http.post(`/prehire-portal/${props.token}/workflow/${key}`, body); savedMessage.value = body.complete === false ? 'Draft saved. Complete this step when you are ready.' : 'Saved to your hire record.'; emit('reload'); } catch (e) { error.value = e.response?.data?.error?.message || 'Unable to save. Please try again.'; } finally { busy.value = false; } }
function saveProfile(complete) {
  if (complete && workflow.value.agreementCredential && !credentialAction.value) {
    error.value = 'Confirm the credentials from your employment agreement or choose to update them.';
    return;
  }
  return save('profile', { values: profile.value, complete, credentialReviewed: !!credentialAction.value });
}
async function upload(key, event) { if (props.preview) return; const file = event.target.files?.[0]; if (!file) return; if (file.size > 10 * 1024 * 1024) { error.value = 'Choose a file up to 10 MB.'; return; } busy.value = true; error.value = ''; try { const body = new FormData(); body.append('file', file); await props.http.post(`/prehire-portal/${props.token}/workflow/${key}/upload`, body); savedMessage.value = 'Your file has been saved.'; emit('reload'); } catch (e) { error.value = e.response?.data?.error?.message || 'Upload failed. Please try again.'; } finally { busy.value = false; event.target.value = ''; } }
function registerMediaFrame(event) {
  if (step.value?.kind !== 'video') return;
  const frame = event.target;
  const origin = new URL(frame.src).origin;
  if (origin === 'https://www.youtube-nocookie.com') {
    frame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'hire-video' }), origin);
    frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }), origin);
  } else if (origin === 'https://player.vimeo.com') {
    for (const value of ['play', 'pause', 'ended']) frame.contentWindow.postMessage({ method: 'addEventListener', value }, origin);
  }
}
function mediaMessage(event) {
  if (step.value?.kind !== 'video' || section.value !== 'steps') return;
  const frame = document.querySelector('.resource-frame');
  if (frame?.contentWindow !== event.source) return;
  let data;
  try { data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data; } catch { return; }
  if (event.origin === 'https://www.youtube-nocookie.com') {
    const state = data?.event === 'onStateChange' ? data.info : data?.info?.playerState;
    if (Number.isInteger(state)) emit('media', state === 1);
  } else if (event.origin === 'https://player.vimeo.com' && ['play', 'pause', 'ended'].includes(data?.event)) emit('media', data.event === 'play');
}
function moduleMessage(event) { if (event.origin !== window.location.origin || !['hire-module-complete', 'hire-module-exit'].includes(event.data?.type)) return; const frame = document.querySelector('.embedded-training iframe'); if (frame?.contentWindow !== event.source) return; if (event.data.type === 'hire-module-exit') navigate('home'); emit('reload'); }
onMounted(() => { selectedKey.value = steps.value.find(s => !employeeStepComplete(s))?.key || steps.value[0]?.key || ''; window.addEventListener('message', moduleMessage); window.addEventListener('message', mediaMessage); });
onBeforeUnmount(() => { window.removeEventListener('message', moduleMessage); window.removeEventListener('message', mediaMessage); emit('media', false); });
</script>

<style scoped>
.fingerprinting-guide :deep(ol), .fingerprinting-guide :deep(ul) { padding-inline-start: 1.5rem; }
.fingerprinting-guide :deep(ol) { list-style: decimal; }
.fingerprinting-guide :deep(ul) { list-style: disc; }
.fingerprinting-guide :deep(ol > li) { margin-block: 1rem; }
.fingerprinting-guide :deep(h3) { margin: 0 0 0.375rem; }

.credential-confirmation{display:grid;gap:8px;border:1px solid var(--hire-border);border-radius:8px;padding:12px}.credential-confirmation label{display:flex;align-items:center;gap:8px}.credential-confirmation input[type=radio]{width:auto}
.profile-field{display:grid;gap:8px}

.handbook-acknowledgement{padding:20px;margin-bottom:24px;border:1px solid var(--hire-border,#dfe5ed);border-radius:12px;background:#f8fafc}.handbook-acknowledgement h3{margin-top:0}.current-heading{scroll-margin-top:20px}.handbook-reference{max-width:none}.hire-workspace :deep(input[type=checkbox]){width:24px;height:24px;min-width:24px;flex:0 0 24px;accent-color:var(--hire-brand);cursor:pointer}.check-label{min-height:48px;align-items:center!important;padding:10px;cursor:pointer}



.hire-workspace{--hire-brand:#243b53;--hire-ink:#15243b;--hire-muted:#55647c;--hire-border:#e1e8ed;--hire-tint:color-mix(in srgb,var(--hire-brand) 7%,white);display:flex;min-height:100vh;background:#fbfcfd;color:var(--hire-ink);font-family:Inter,Arial,sans-serif;font-size:14px;line-height:1.5}
*{box-sizing:border-box}h1,h2,h3,p{margin:0}h2{font-size:17px;line-height:1.35}h3{font-size:16px}h1,h2,h3{color:var(--hire-ink);font-family:inherit}p{color:var(--hire-muted);margin:9px 0 16px}button,.button{font:inherit;display:inline-flex;align-items:center;justify-content:center;gap:9px;border:1px solid var(--hire-border);background:#fff;color:var(--hire-brand);border-radius:6px;padding:10px 15px;text-decoration:none;font-weight:600;cursor:pointer}button:hover,.button:hover{background:var(--hire-tint)}button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible{outline:3px solid color-mix(in srgb,var(--hire-brand) 55%,white);outline-offset:3px}button:disabled{opacity:.5;cursor:not-allowed}.primary{background:var(--hire-brand);color:#fff;border-color:var(--hire-brand)}.primary:hover{background:color-mix(in srgb,var(--hire-brand) 88%,black)}a{color:var(--hire-brand)}
.hire-nav{width:196px;flex-shrink:0;background:#fff;border-right:1px solid var(--hire-border);padding:22px 10px;display:flex;flex-direction:column;position:sticky;top:0;height:100vh}.tenant-brand{height:118px;display:flex;align-items:center;justify-content:center;padding:0 14px 20px;text-align:center;font-size:23px;color:var(--hire-brand)}.tenant-brand img{max-width:100%;max-height:98px;object-fit:contain}.hire-nav nav{display:grid;gap:5px}.hire-nav nav button{justify-content:flex-start;border:0;font-weight:500;padding:13px 16px;color:#455673;background:transparent}.hire-nav nav button.selected{background:var(--hire-tint);color:var(--hire-brand);font-weight:700}.nav-check{margin-left:auto;color:var(--hire-brand)}.nav-bottom{margin-top:auto;color:var(--hire-brand);text-align:center;padding:38px 5px 16px}.nav-bottom p{color:var(--hire-brand);font-family:Georgia,serif;font-style:italic;font-size:23px;line-height:1.35}.hire-page{min-width:0;flex:1}.hire-topbar{height:60px;background:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 28px;color:var(--hire-muted);font-size:12px}.person{display:flex;align-items:center;gap:12px;font-size:14px;color:var(--hire-ink)}.person img,.avatar{width:38px;height:38px;border-radius:50%;object-fit:cover}.avatar{display:grid;place-items:center;background:#647986;color:#fff}.hire-hero{background-position:center 43%;background-size:cover;min-height:187px;padding:28px 38px;color:#fff;display:flex;justify-content:space-between;gap:24px;align-items:center}.hire-hero .eyebrow{text-transform:uppercase;letter-spacing:2px;font-size:12px;margin:0 0 7px;color:#fff}.hire-hero h1{color:#fff;font-size:clamp(26px,2.8vw,40px);letter-spacing:-.7px;font-weight:700;line-height:1.2;margin-bottom:9px}.hire-hero p{color:#fff;max-width:760px;margin-bottom:0}.hero-tagline{font:italic 24px/1.4 Georgia,serif;max-width:230px!important;text-align:right}.hire-body{display:grid;grid-template-columns:230px minmax(0,1fr) 248px;gap:18px;padding:22px;align-items:start}.hire-body.overview{grid-template-columns:minmax(0,1fr) 270px}.hire-main{display:grid;gap:16px;min-width:0}.card{background:#fff;border:1px solid var(--hire-border);border-radius:12px;padding:22px;box-shadow:0 2px 6px #15243b05}.step-sidebar{padding:20px 12px;position:sticky;top:16px}.step-sidebar h2{font-size:14px;padding:0 6px}.step-sidebar progress{margin:15px 6px 6px;width:calc(100% - 12px)}progress{height:10px;width:100%;appearance:none;border:0;border-radius:9px;background:#e4e9ed;overflow:hidden}progress::-webkit-progress-bar{background:#e4e9ed}progress::-webkit-progress-value{background:var(--hire-brand);border-radius:9px}progress::-moz-progress-bar{background:var(--hire-brand)}.progress-caption{display:flex;justify-content:space-between;font-size:11px;color:var(--hire-muted);padding:0 6px}.steps{list-style:none;margin:23px 0 0;padding:0}.steps li{position:relative}.steps li:not(:last-child):before{content:'';position:absolute;top:30px;bottom:-16px;left:20px;width:1px;background:#d2ddd8}.steps button{position:relative;width:100%;text-align:left;justify-content:flex-start;font-size:12px;font-weight:500;border:0;background:transparent;padding:12px 6px;gap:11px;color:var(--hire-muted);min-height:53px}.steps button.current{background:var(--hire-tint);font-weight:700;color:var(--hire-brand)}.steps button.complete{color:var(--hire-brand)}.step-dot{width:29px;height:29px;border:2px solid #c4cdce;border-radius:50%;display:grid;place-items:center;background:#fff;flex:none;font-size:11px}.complete .step-dot{background:var(--hire-brand);border-color:var(--hire-brand);color:#fff}.step-dot svg{width:17px;height:17px}.current .step-dot{border-color:var(--hire-brand);box-shadow:0 0 0 3px var(--hire-tint);color:var(--hire-brand)}.current.complete .step-dot{color:white}small{display:block;color:var(--hire-muted);font-size:11px;margin-top:3px;font-weight:400}.archive-link{margin-top:22px;border:0;border-top:1px solid var(--hire-border);border-radius:0;padding:20px 6px 0;align-items:flex-start;text-align:left;font-size:12px}.archive-link small{margin-top:9px;line-height:1.6}.current-heading{display:flex;align-items:center;gap:15px;padding:18px}.current-heading p{font-size:12px;margin:4px 0 0}.current-heading .badge{margin-left:auto}.large-icon{width:48px;height:48px;display:grid;place-items:center;border-radius:8px;background:var(--hire-tint);color:var(--hire-brand);flex:none}.large-icon svg{height:29px;width:29px}.support-rail{display:grid;gap:16px}.support-rail h2{font-size:15px}.support-rail p{font-size:13px}.support-rail button{width:100%;font-size:12px;padding:12px 8px}.status-card{background:var(--hire-tint)}.status-title{display:flex;gap:10px;align-items:center;margin:16px 0;font-size:17px}.status-title svg{color:#d99324}.card-heading{display:flex;align-items:center;gap:11px;margin-bottom:12px}.card-heading svg{color:var(--hire-brand)}dl{margin:16px 0 0;border-top:1px solid #d3dedd;padding-top:10px}dt{font-size:11px;color:var(--hire-muted);margin-top:10px}dd{margin:3px 0 0;font-size:13px;overflow-wrap:anywhere}.welcome-card{min-height:245px;border-radius:7px;background-size:cover;background-position:center;display:flex;flex-direction:column;justify-content:space-between;padding:23px;color:white}.welcome-card p{font-size:24px;line-height:1.35;color:white;font-weight:600}.welcome-card img{max-width:115px;max-height:55px;object-fit:contain;align-self:center;background:white;border-radius:5px;padding:6px}.welcome-card strong{text-align:center;font-size:23px}.notice{display:flex;gap:12px;padding:17px;border-radius:7px;background:#fff7e7;border:1px solid #fae1a4;color:#624d27}.notice p{font-size:13px;color:inherit;margin:5px 0 0}.notice svg{flex:none;color:#c78922}.notice.error{background:#fff0ef;border-color:#ecc6c4;color:#922d25}.notice.success{background:var(--hire-tint);color:var(--hire-brand);border-color:#cbded6}.overview-progress{display:flex;gap:22px;align-items:center}.overview-progress>div{flex:1}.overview-progress p{margin:6px 0 9px;font-size:13px}.overview-progress>strong{font-size:25px;color:var(--hire-brand)}.overview-progress button{font-size:12px}.overview-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.copy-line{display:flex;gap:8px;align-items:center}.copy-line input{min-width:0;flex:1;font-size:12px;background:#f6f9fa}.copy-line button{padding:9px;font-size:12px}.checklist-row{display:flex;gap:13px;align-items:center;border-bottom:1px solid var(--hire-border);padding:15px 0;font-size:13px}.checklist-row:last-child{border:0}.checklist-row>div,.checklist-row>strong{flex:1}.checklist-row button{font-size:11px;padding:6px 12px}.check-circle{width:33px;height:33px;display:grid;place-items:center;background:#f0f3f5;color:#74808d;border-radius:50%}.check-circle svg{width:19px}.check-circle.done{color:white;background:var(--hire-brand)}.badge{display:inline-flex;border-radius:6px;background:#f0f2f4;color:#56677e;font-size:10px;padding:4px 8px;white-space:nowrap;font-weight:600}.badge.done{background:var(--hire-tint);color:var(--hire-brand)}.step-actions{display:flex;justify-content:space-between;align-items:center;margin:8px 0}.step-actions span{font-size:12px;color:var(--hire-muted)}.profile-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}.profile-grid .wide{grid-column:1/-1}label{display:block;font-size:12px;font-weight:600;color:var(--hire-ink)}input:not([type=checkbox]):not([type=file]),textarea{font:inherit;font-weight:400;border:1px solid #ccd6e1;border-radius:5px;padding:10px 11px;width:100%;margin-top:6px;background:#fff;color:var(--hire-ink)}input:disabled,textarea:disabled{background:#f7f9fa!important;color:#526074!important}fieldset{padding:0;margin:0;border:0;min-width:0}.form-actions{display:flex;justify-content:flex-end;gap:12px;margin:23px 0 0}.upload-card{margin:22px 0 0;padding:20px;background:#f9fbfc;border:1px dashed #b9cfc8;border-radius:7px;display:grid;gap:10px}.upload-card p{margin:0}.headshot-preview{width:180px;height:180px;object-fit:cover;border-radius:8px}.profile-photo{float:right;width:75px;height:75px;object-fit:cover;border-radius:50%;margin:0 0 12px 15px}.resource-frame{width:100%;height:640px;border:0;border-radius:6px;background:#f4f6f7}.resource-step video{width:100%;max-height:520px;border-radius:6px}.check-label{display:flex;gap:11px;align-items:flex-start;margin:22px 0;font-weight:400;font-size:13px}.check-label input{margin-top:3px;accent-color:var(--hire-brand)}.meeting-person{display:flex;gap:14px;margin:12px 0}.meeting-person p{margin:4px 0}.embedded-training{padding:0;overflow:hidden}.embedded-training iframe{width:100%;height:950px;border:0}.documents-page{max-width:1100px;padding:25px;margin:auto;display:grid;gap:20px}.package-links{display:flex;gap:16px;flex-wrap:wrap}.messages-page :deep(.ph-chat-wrap){width:100%;height:650px}.messages-page :deep(.ph-chat){width:100%;border:1px solid var(--hire-border);border-radius:8px}.messages-page :deep(.ph-chat-toggle){display:none}.messages-page{padding:24px;max-width:1000px;margin:auto}.muted{font-size:12px}footer{padding:25px 30px;display:flex;justify-content:space-between;border-top:1px solid var(--hire-border);color:var(--hire-muted);font-size:12px;margin-top:20px}footer button{padding:0;border:0;background:none;font-size:12px}
.hire-body.document-reading{grid-template-columns:220px minmax(0,1fr)}.document-reading .support-rail{grid-column:2;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}.document-reading .support-rail .welcome-card{display:none}
@media(min-width:1650px){.hire-body{padding:26px 32px;gap:24px;grid-template-columns:250px minmax(0,1fr) 280px}.hire-nav{width:215px}.hire-hero{min-height:200px}.steps button{font-size:13px}}
@media(min-width:1650px){.hire-body.document-reading{grid-template-columns:240px minmax(0,1fr)}}
@media(max-width:1200px){.hire-body{grid-template-columns:205px minmax(0,1fr)}.support-rail{grid-column:2;grid-template-columns:1fr 1fr}.support-rail .welcome-card{display:none}.hire-body.overview{grid-template-columns:1fr}.overview .support-rail{grid-column:1}.hire-nav{width:174px}.hero-tagline{display:none}}
@media(max-width:760px){.hire-workspace{display:block}.hire-nav{position:static;width:100%;height:auto;padding:8px 12px;display:block}.tenant-brand{height:54px;justify-content:flex-start;padding:0 0 10px}.tenant-brand img{max-height:45px;max-width:130px}.hire-nav nav{display:flex;overflow:auto;gap:3px}.hire-nav nav button{padding:9px;white-space:nowrap;font-size:12px}.hire-nav nav svg{width:17px}.nav-bottom{display:none}.hire-topbar{height:52px;padding:0 18px}.hire-hero{padding:24px 20px;min-height:170px}.hire-body{display:flex;flex-direction:column;padding:14px;gap:14px}.step-sidebar{position:static;width:100%;padding:15px}.steps{display:flex;overflow-x:auto;margin-top:12px;gap:5px}.steps li{min-width:150px}.steps li:before{display:none}.steps button{font-size:11px;padding:8px}.archive-link{margin-top:8px;padding-top:12px}.archive-link small{display:none}.hire-main,.support-rail{width:100%}.support-rail{grid-template-columns:1fr}.overview-grid,.profile-grid{grid-template-columns:1fr}.overview-progress{flex-wrap:wrap}.overview-progress>div{min-width:180px}.overview-progress button{width:100%}.current-heading{padding:15px}.current-heading .badge{display:none}.card{padding:17px}.resource-frame{height:540px}.step-actions button{font-size:12px;padding:10px}.checklist-row{gap:9px;font-size:12px}.checklist-row .badge{display:none}.documents-page{padding:14px}.messages-page{padding:8px}footer{padding:20px 16px}}
/* Portal chrome stays neutral; company logos and handbook artwork keep their identity. */
.hire-workspace{background:#f5f7fa;--hire-border:#dfe5ed;--hire-muted:#5c6d82}
.hire-topbar{position:sticky;top:0;z-index:20;min-height:72px;height:auto;border-bottom:1px solid var(--hire-border);gap:16px}
.portal-identity{display:flex;align-items:center;gap:20px;min-width:0}.portal-identity>span{font-weight:700;color:var(--hire-ink)}
.hire-plotline-brand{border-left:1px solid var(--hire-border);padding:10px 0 10px 20px;color:var(--hire-muted)}
.hire-plotline-brand :deep(a){color:var(--hire-ink)!important}.hire-plotline-brand :deep(strong){font-size:24px}
.current-heading,.handbook-reference h2{scroll-margin-top:100px}.hire-hero{min-height:180px}.nav-bottom p{color:var(--hire-muted);font-family:inherit;font-weight:500;font-size:15px;line-height:1.6}
.handbook-reference{scroll-margin-top:72px;padding:30px clamp(18px,3vw,44px) 48px;gap:22px}.reference-header{display:flex;justify-content:space-between;gap:24px;align-items:center}
.reference-title{display:flex;align-items:center;gap:18px}.reference-icon{display:grid;place-items:center;width:52px;height:52px;flex-shrink:0;background:#e7edf4;border:1px solid #d9e2ee;border-radius:14px;color:#334e68}.reference-icon svg{width:26px;height:26px}
.reference-eyebrow{display:block;color:var(--hire-muted);text-transform:uppercase;letter-spacing:.12em;font-size:10px;font-weight:650;margin-bottom:6px}.reference-header h2{font-size:25px;letter-spacing:-.6px;font-weight:650}.reference-header p{margin:5px 0 0;font-size:14px}.reference-header button{flex-shrink:0}
.reference-note{display:flex;align-items:center;gap:14px;padding:15px 18px;border:1px solid #dbe4ed;border-radius:10px;background:#eef3f8}.reference-badge{padding:5px 9px;background:#fff;border:1px solid #dbe4ed;border-radius:6px;font-size:11px;font-weight:650;color:#334e68;white-space:nowrap}.reference-note p{margin:0;font-size:13px}
@media(max-width:760px){.hire-topbar{padding:8px 14px;min-height:64px}.portal-identity{gap:12px}.hire-plotline-brand{padding:7px 0 7px 12px}.hire-plotline-brand :deep(>span){display:none}.person{font-size:12px;gap:8px}.person strong{max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.handbook-reference{padding:24px 14px 32px}.reference-header{align-items:flex-start;flex-direction:column;gap:16px}.reference-header h2{font-size:23px}.reference-note{align-items:flex-start;flex-direction:column;gap:9px}.reference-title{gap:12px}}
</style>
