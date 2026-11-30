// Curated English practice sets, organized by target sound AND spelling.
// Instructional suggestions, not an exhaustive or validated curriculum. Tutors review
// pronunciation (including regional variation) and spelling-to-phoneme mapping.
const rows = [
 ['short-a','Short vowels','Short A /æ/','a','cat map sat bag jam fan flat clap trap splash'],
 ['short-e','Short vowels','Short E /ɛ/','e','bed red hen pen ten step kept best bend dress'],
 ['short-i','Short vowels','Short I /ɪ/','i','sit pin fin lip dip ship fish thin brick stick'],
 ['short-o','Short vowels','Short O','o','hop pot top log dog fox hot stop frog block'],
 ['short-u','Short vowels','Short U /ʌ/','u','sun cup cut bus fun mud run duck luck drum'],
 ['long-a-ai','Long vowels','Long A /eɪ/','ai · vowel team','rain train snail paint mail tail sail wait chain brain grain stain plain drain faint'],
 ['long-a-ay','Long vowels','Long A /eɪ/','ay · vowel team','day play stay tray way pay may say hay lay spray stray clay gray away'],
 ['long-a-ea','Long vowels','Long A /eɪ/','ea · uncommon vowel team','great break steak'],
 ['long-a-eigh','Long vowels','Long A /eɪ/','eigh · advanced spelling','eight weight weigh sleigh neighbor freight'],
 ['long-a-ae','Long vowels','Long A /eɪ/','a_e · split vowel spelling','cake name late shape lake game tape gate plate plane brave flame skate'],
 ['long-e-ee','Long vowels','Long E /iː/','ee · vowel team','see tree green feet meet seed deep sleep sheep sweet speech street'],
 ['long-e-ea','Long vowels','Long E /iː/','ea · vowel team','eat seat meat team leaf sea beach peach teach reach dream cream steam'],
 ['long-e-y','Long vowels','Long E /iː/','final y','happy funny puppy sunny tiny baby candy silly windy rainy'],
 ['long-i-igh','Long vowels','Long I /aɪ/','igh · trigraph','light night right tight sight bright flight high sigh'],
 ['long-i-ie','Long vowels','Long I /aɪ/','ie · vowel team','pie tie lie die'],
 ['long-i-ie-split','Long vowels','Long I /aɪ/','i_e · split vowel spelling','bike time side ride kite five line mine shine drive slide'],
 ['long-o-oa','Long vowels','Long O /oʊ/','oa · vowel team','boat coat goat road soap load loaf oak float coast toast roast'],
 ['long-o-ow','Long vowels','Long O /oʊ/','ow · vowel team','snow grow show slow blow flow glow throw low row bowl'],
 ['long-o-oe','Long vowels','Long O /oʊ/','oe · vowel team','toe hoe foe'],
 ['long-o-oe-split','Long vowels','Long O /oʊ/','o_e · split vowel spelling','home hope rope note nose rose bone cone stone phone drove'],
 ['long-u-yoo','Long vowels','Long U /juː/','u_e · split vowel spelling','cute cube mule fuse'],
 ['long-u-oo','Long vowels','Long U /uː/','oo · vowel team','moon food room pool cool school spoon bloom tooth smooth'],
 ['long-u-ue','Long vowels','Long U /uː/','ue · vowel team','blue clue glue true'],
 ['digraph-sh','Consonant patterns','/ʃ/','sh','ship shop shed shell wish fish brush splash fresh dish'],
 ['digraph-ch','Consonant patterns','/tʃ/','ch','chat chin chop chip chest check lunch much rich beach'],
 ['digraph-th-voiceless','Consonant patterns','/θ/','th · voiceless','thin thick bath moth path thumb thorn'],
 ['digraph-th-voiced','Consonant patterns','/ð/','th · voiced','that this them then those these mother father'],
 ['digraph-ng','Consonant patterns','/ŋ/','ng','sing ring song long king wing thing bring string spring'],
 ['blend-initial','Consonant patterns','Initial blends','bl cl fl gl pl sl','black clap flat glad plan sled blend clip flip slip'],
 ['blend-s','Consonant patterns','Initial s-blends','st sp sk sm sn sw','stop spot skip smell snow swim stamp spin snack sweep'],
 ['blend-final','Consonant patterns','Final blends','nd nt st mp','hand sand land tent bent nest best lamp camp jump'],
 ['r-ar','R-controlled vowels','ar','ar','car far star park barn farm hard card sharp start'],
 ['r-or','R-controlled vowels','or','or','corn fork storm short horse north sort porch'],
 ['r-er','R-controlled vowels','/ɝ/','er','her fern term herd serve nerve'],
 ['r-ir','R-controlled vowels','/ɝ/','ir','bird girl shirt dirt first third stir'],
 ['r-ur','R-controlled vowels','/ɝ/','ur','turn burn curl hurt nurse purse burst'],
 ['diphthong-oi','Diphthongs','/ɔɪ/','oi','coin boil soil foil oil join point voice choice'],
 ['diphthong-oy','Diphthongs','/ɔɪ/','oy','boy toy joy enjoy royal loyal'],
 ['diphthong-ou','Diphthongs','/aʊ/','ou','out loud cloud sound round found house mouse'],
 ['diphthong-ow','Diphthongs','/aʊ/','ow','cow now how down town brown crown frown'],
 ['silent-kn','Silent letters','Initial silent k','kn','knee know knot knife knock knit knight'],
 ['silent-wr','Silent letters','Initial silent w','wr','write wrong wrist wrap wreck wrench'],
 ['silent-mb','Silent letters','Final silent b','mb','lamb thumb comb climb crumb'],
 ['multi-closed','Multisyllabic words','Closed syllables','compound / closed','sunset picnic rabbit basket kitten napkin lesson magnet'],
 ['multi-open','Multisyllabic words','Open syllables','open vowel','robot tiger music paper pilot even hotel'],
 ['morph-prefix','Morphology','Prefixes','un re pre','unpack unhappy refill remake preview preheat'],
 ['morph-suffix','Morphology','Suffixes','ful less ness','helpful hopeful careless endless kindness softness'],
];
export const phonicsCollections = Object.freeze(rows.map(([id,family,sound,pattern,words])=>Object.freeze({id,family,sound,pattern,kind:pattern.includes('vowel team')?'Vowel teams':pattern.includes('split vowel')?'Split vowel spellings':pattern.includes('trigraph')?'Trigraphs':pattern.includes('advanced')?'Advanced spellings':family==='Short vowels'?'Single vowel letters':'Other patterns',words:Object.freeze(words.split(' '))})));
export const phonicsFamilies = [...new Set(phonicsCollections.map(c=>c.family))];
export function findPhonicsCollections({family='',sound='',kind='',query=''}={}) {
 const q=String(query).trim().toLowerCase();
 return phonicsCollections.filter(c=>(!family||c.family===family)&&(!sound||c.sound===sound)&&(!kind||c.kind===kind)&&(!q||`${c.sound} ${c.pattern} ${c.words.join(' ')}`.toLowerCase().includes(q)));
}
export function mergePracticeWords(existing, additions, limit=100){
 const words=String(existing||'').split(/[\s,;]+/).filter(Boolean);
 const unique=[...new Set([...words,...additions].map(w=>w.toLowerCase()))];
 if(unique.length>limit)throw new Error(`A practice list supports up to ${limit} unique words.`);
 return unique.join(', ');
}
