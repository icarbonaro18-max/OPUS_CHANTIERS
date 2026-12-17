import {checkDevis,clientKeys,mergeSheet,readSheet,sheetInfo,sheetVersion,projectOnly} from './chantier-sheet.js';
import {sheetFiles,sheetSource} from './project-autofill.js';
import {planSheetClient,saveSheetClient} from './sheet-client.js';
import {safeName} from './cloud.js';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={
 name:'Titre du chantier',chantier:'Nature des travaux',devis:'Numéro du devis',reference:'Référence client / commande',
 siteName:'Établissement / bâtiment',adresse:'Adresse du chantier',siteNotes:'Sites et précisions d’accès',
 contact:'Contact sur place',telephone:'Téléphone sur place',email:'E-mail sur place',
 client:'Client / raison sociale',clientDetail:'Service / complément',billingAddress:'Adresse de facturation',
 clientContact:'Interlocuteur du client',clientPhone:'Téléphone du client',clientEmail:'E-mail du client',
 siret:'SIRET',vat:'N° de TVA',responsable:'Responsable OPUS',controleur:'Organisme de contrôle',
 rapportRef:'Référence du rapport',notes:'Consignes générales'
};
const work=['name','chantier','devis','reference'];
const place=['siteName','adresse','siteNotes','contact','telephone','email'];
const team=['responsable','controleur','rapportRef','notes'];
const multiline=['adresse','siteNotes','chantier','clientDetail','billingAddress','notes'];
const wide=['name','chantier','siteName','adresse','siteNotes','contact','client','notes'];
export function projectDetails(data){
 return ['client',...place,'chantier','devis','reference',...team.slice(0,-1)]
  .filter(key=>data[key]||['client','adresse','devis'].includes(key))
  .map(key=>`<div class="detailField"><strong>${labels[key]}</strong><span>${esc(data[key]||'À compléter')}</span></div>`).join('');
}
export function formFields(data,sheet=null){
 const group=(title,keys)=>`<h3 class="wide projectGroup">${title}</h3>`+keys.map(key=>{
  if(key==='siteNotes'&&!data[key]&&!sheet?.siteNotes)return '';
  const value=esc(data[key]),id='f-'+key;
  const type=/email$/i.test(key)?'email':/phone$/i.test(key)?'tel':'text';
  const attr=`id="${id}" data-project-key="${key}"${key==='devis'&&sheet?' readonly':''}`;
  const alternative=sheet?.[key]&&data[key]!==sheet[key]&&key!=='devis';
  return `<div class="${wide.includes(key)?'wide':''}"><label for="${id}">${labels[key]}</label>
    ${multiline.includes(key)?`<textarea ${attr} rows="2">${value}</textarea>`:`<input ${attr} type="${type}" value="${value}">`}
    ${alternative?`<button type="button" class="secondary sheetChoice" data-choose="${key}">Reprendre du PDF · ${esc(sheet[key])}</button>`:''}</div>`;
 }).join('');
 return group('Chantier',work)+group('Lieu d’intervention',place)
  +group('Client',sheet?clientKeys:['client'])+group('Suivi OPUS',team);
}
export function readFields(data,container=document){
 const result={...data};
 for(const input of container.querySelectorAll('[data-project-key]'))result[input.dataset.projectKey]=input.value.trim();
 return result;
}

function suggestions(meta,sheet,project,source){
 const initial={...meta};
 // A validated correction is always the default. Offer the clean version of
 // a known legacy import when its address still contains extra header lines.
 const old=[meta.sheetImport,meta.coordinateSource].find(s=>s&&s.fileId===source?.fileId&&s.parserVersion!==sheetVersion);
 const extraLines=sheet.adresse&&meta.adresse?.includes(sheet.adresse)&&meta.adresse!==sheet.adresse;
 const oldList=!sheet.adresse&&sheet.siteNotes&&/^[*•]/m.test(meta.adresse||'');
 if(old&&!meta.contactVerified&&(extraLines||oldList)){
  initial.adresse=sheet.adresse||'';
  if(sheet.chantier&&/[‘¬»∞]/.test(meta.chantier))initial.chantier=sheet.chantier;
 }
 return sheetInfo(initial,sheet,{folderName:project?.name});
}

function description(sheet){
 const count=sheet.tasks.length;
 return `<details class="sheetTasks"><summary>${count} poste${count===1?'':'s'} de travaux · feuille du ${esc(sheet.sheetDate)}</summary>
  ${sheet.tasks.map(t=>`<p><b>${esc(t.code+' – '+t.title)}</b> ${esc([t.quantity,t.unit].filter(Boolean).join(' '))}</p>`).join('')}</details>`;
}

function editor(ctx,options,meta){
 const creating=!ctx.project;
 const formId=creating?'newForm':'sheetForm';
 ctx.modal(creating?'Créer un chantier':'Reprendre la feuille de chantier',`<form id="${formId}" class="sheetEditor" autocomplete="off">
  <fieldset class="sheetControls"><div class="sheetInput">${options}
   <p role="status" id="sheetState"></p><div id="sheetTasks"></div></div>
   <div id="sheetPreview" class="formGrid"></div>
   ${creating?`<label for="newCat">Rubrique</label><select id="newCat">${ctx.categories.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>`:''}
   <div id="sheetClient" hidden><label><input id="sheetLink" type="checkbox" checked><span id="sheetAction"></span></label>
    <small>Seuls les champs vides d’une fiche existante seront complétés. Les coordonnées du client sont conservées au Bureau.</small></div>
   <p role="alert" id="sheetError" class="warning" hidden></p>
   <div class="actionRow"><button id="sheetConfirm" type="submit" ${creating?'':'disabled'}>${creating?'Créer le chantier partagé':'Valider la reprise'}</button></div>
  </fieldset></form>`);
 const form=document.getElementById(formId),byId=id=>form.querySelector('#'+id);
 const preview=byId('sheetPreview'),state=byId('sheetState'),confirm=byId('sheetConfirm'),error=byId('sheetError');
 const clientBox=byId('sheetClient'),link=byId('sheetLink'),controls=form.querySelector('fieldset');
 let sheet=null,source=null,blob=null,plan=null,revision=0,folder=null,baseline=meta;
 const active=()=>form.isConnected&&(!form.closest('dialog')||form.closest('dialog').open);
 function updatePlan(){
  clientBox.hidden=!sheet;
  if(!sheet){plan=null;return;}
  plan=planSheetClient(ctx.ui.data.clients,readFields({},preview),meta);
  const blocked=plan.action==='none'||plan.action==='ambiguous';
  byId('sheetAction').textContent=plan.message;
  link.disabled=blocked;link.hidden=blocked;
  clientBox.querySelector('small').hidden=blocked;
 }
 function show(data){
  preview.innerHTML=formFields(data,sheet);
  byId('sheetTasks').innerHTML=sheet?description(sheet):'';
  for(const button of preview.querySelectorAll('[data-choose]')){
   button.onclick=()=>{
    const key=button.dataset.choose;
    byId('f-'+key).value=sheet[key];
    button.remove();updatePlan();
   };
  }
  updatePlan();
 }
 if(creating)show(meta);
 preview.oninput=updatePlan;
 const load=async file=>{
  const current=++revision;
  if(creating&&!sheet&&!confirm.disabled)baseline=readFields(meta,preview);
  sheet=source=blob=null;error.hidden=true;confirm.disabled=true;
  preview.replaceChildren();byId('sheetTasks').replaceChildren();clientBox.hidden=true;
  if(!file){
   state.textContent='';
   if(creating){show(baseline);confirm.disabled=false;}
   return;
  }
  state.textContent='Lecture de la feuille…';
  try{
   if(!/\.pdf$/i.test(file.name))throw Error('Choisissez une feuille de chantier au format PDF.');
   if(file.size>25*1024*1024)throw Error('PDF limité à 25 Mo.');
   const pdf=file.blob||await ctx.g.bytes(file.id,file);
   const result=await (ctx.read||readSheet)(pdf);
   if(current!==revision||!active())return;
   const candidate={...baseline};
   if(creating&&candidate.responsable===meta.responsable&&result.responsable)candidate.responsable='';
   const origin=creating?null:sheetSource(file);
   const data=suggestions(candidate,result,ctx.project,origin);
   sheet=result;source=origin;blob=creating?pdf:null;
   show(data);
   state.textContent=(!result.adresse?'Adresse du chantier non identifiée. Vérifiez le lieu d’intervention. ':'')
    +(creating?'Vérifiez les informations avant la création. Le PDF sera classé dans le chantier.':'Vérifiez les champs proposés. L’avancement et les ajouts manuels seront conservés.');
   confirm.disabled=false;
  }catch(e){if(current===revision&&active())state.textContent=e.message;}
 };
 form.onsubmit=async event=>{
  event.preventDefault();
  if(controls.disabled||confirm.disabled||!active())return;
  controls.disabled=true;error.hidden=true;
  try{
   ctx.guard();
   const values=readFields({},preview);
   if(!values.name)throw Error('Saisissez le titre du chantier.');
   if(sheet)checkDevis(values,sheet);
   const approved=plan,saveClient=sheet&&link.checked&&!link.disabled;
   await ctx.prepare();
   if(!active())return;
   ctx.guard();
   if(creating&&!folder){
    const parent=byId('newCat').value;
    const name=safeName((values.devis?values.devis+' - ':'')+values.name);
    if(await ctx.g.named(parent,name))throw Error('Ce chantier existe déjà dans cette rubrique. Ouvrez son dossier pour reprendre la feuille.');
    if(!active())return;
    folder=await ctx.g.folder(parent,name);
    for(const id of ['newCat','sheetUpload','sheetClear','f-name','f-devis'])if(byId(id))byId(id).disabled=true;
   }
   if(blob&&!source){
    const dest=await ctx.g.folder(folder.id,'01_FEUILLE_CHANTIER');
    const filename=safeName(blob.name.replace(/\.pdf$/i,'')).slice(0,105)+'.pdf';
    const uploaded=await ctx.g.upload(dest.id,filename,blob,p=>{state.textContent='Envoi de la feuille · '+p+' %';});
    source=sheetSource(uploaded);
   }
   ctx.guard();
   const next=sheet?mergeSheet(meta,sheet,source):{...meta};
   Object.assign(next,values,{contactVerified:true});
   projectOnly(next,meta);
   if(saveClient)Object.assign(next,await saveSheetClient(ctx.ui,values,meta,approved));
   ctx.guard();
   await ctx.save(folder||ctx.project,next);
   await ctx.done(folder||ctx.project,active());
  }catch(e){
   error.textContent=(folder?'Dossier créé. Réessayez ici pour terminer. ':'')+e.message;
   error.hidden=false;error.scrollIntoView?.({block:'nearest'});
  }finally{controls.disabled=false;}
 };
 return {load,byId,state};
}

export function newProject(ctx){
 ctx.guard();
 const {load,byId}=editor(ctx,`<label for="sheetUpload">Préremplir avec une feuille de chantier (PDF sans prix, facultatif)</label>
  <input id="sheetUpload" type="file" accept=".pdf,application/pdf">
  <button type="button" class="secondary" id="sheetClear" hidden>Retirer la feuille</button>`,
  {tasks:[],observations:[],responsable:ctx.userName});
 const upload=byId('sheetUpload'),clear=byId('sheetClear');
 upload.onchange=()=>{
  const file=upload.files[0];clear.hidden=!file;
  return load(file?{name:file.name,blob:file}:null);
 };
 clear.onclick=()=>{upload.value='';clear.hidden=true;return load(null);};
}

export async function importSheet(ctx,uploaded=null){
 ctx.guard();
 const files=uploaded||await sheetFiles(ctx.g,ctx.project,{nested:true});
 ctx.guard();
 if(!files.length){
  ctx.modal('Reprendre la feuille de chantier','<p>Aucun PDF trouvé. Ajoutez la feuille sans prix dans Documents → 01_FEUILLE_CHANTIER.</p>');
  return;
 }
 const {load,byId,state}=editor(ctx,`<label for="sheetFile">Feuille de chantier sans prix</label>
  <select id="sheetFile">${files.length>1?'<option value="">Choisir une feuille…</option>':''}${files.map((f,i)=>`<option value="${i}">${esc(f.name)}</option>`).join('')}</select>
  <button type="button" class="secondary" id="sheetRead">Relire la feuille</button>`,ctx.meta);
 const select=byId('sheetFile'),retry=byId('sheetRead');
 select.onchange=retry.onclick=()=>{retry.disabled=!select.value;return load(files[select.value]);};
 if(files.length===1)await load(files[0]);
 else {retry.disabled=true;state.textContent='Plusieurs feuilles disponibles. Choisissez celle à utiliser.';}
}
