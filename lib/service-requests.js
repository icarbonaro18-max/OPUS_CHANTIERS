import {bindCalendarDateNotice} from './calendar-day-notice.js';
import {mountOutlook} from '../commandes/outlook.js';
import {withCalendarHistory} from './calendar-undo.js';
import {planningOriginals,reassignPlanning} from './planning-reassign.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pending=new WeakMap();
export const pendingServiceFiles=record=>pending.get(record)||[];
export const restoreServiceFiles=(record,files)=>{if(files.length)pending.set(record,[...files]);};
export function parseServiceRequest(text){
 const x=JSON.parse(text);if(!x||Array.isArray(x)||!['visit','intervention'].includes(x.kind))throw Error('La lecture n’a pas produit une demande exploitable. Réessayez ou saisissez la demande manuellement.');
 const out={kind:x.kind};for(const k of ['title','request','clientName','clientPhone','clientEmail','billingAddress','siteName','siteAddress','siteContact','sitePhone','siteEmail','siteAccess','reference','uncertainties']){if(x[k]!=null&&typeof x[k]!=='string')throw Error('Champ extrait invalide : '+k);out[k]=(x[k]||'').trim();}return out;
}
async function sourceImages(files){const images=[];for(const file of files){if(file.size>10000000)throw Error('Pièce jointe limitée à 10 Mo.');if(/\.pdf$/i.test(file.name)){
 const pdfjs=await import('../vendor/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc=new URL('../vendor/pdf.worker.mjs',import.meta.url).href;const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer())});try{const pdf=await task.promise;if(images.length+pdf.numPages>6)throw Error('Sélectionnez au maximum six pages au total pour une demande.');for(let i=1;i<=pdf.numPages;i++){const p=await pdf.getPage(i),v=p.getViewport({scale:1}),view=p.getViewport({scale:Math.min(1.5,1400/Math.max(v.width,v.height))}),c=document.createElement('canvas');c.width=view.width;c.height=view.height;await p.render({canvasContext:c.getContext('2d'),viewport:view}).promise;images.push(c.toDataURL('image/jpeg',.75));p.cleanup();}}finally{await task.destroy();}
 }else if(/image\/(jpeg|png|webp)/.test(file.type)){const bitmap=await createImageBitmap(file);try{const c=document.createElement('canvas'),scale=Math.min(1,1400/Math.max(bitmap.width,bitmap.height));c.width=Math.round(bitmap.width*scale);c.height=Math.round(bitmap.height*scale);c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height);images.push(c.toDataURL('image/jpeg',.75));}finally{bitmap.close();}}else throw Error('Utilisez des pièces PDF, JPEG, PNG ou WebP.');
 if(images.length>6||images.reduce((n,s)=>n+s.length,0)>3000000)throw Error('Pièces trop volumineuses : sélectionnez moins de pages.');}return images;}
export function mountServiceImport(ui,root,kind){if(!ui.canPlan())return;const heading=root.querySelector('.pageHeading');if(!heading)return;const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent='Importer un e-mail / ordre de service';heading.append(button);button.onclick=()=>openServiceImport(ui,kind);}
export function openServiceImport(ui,defaultKind){if(!ui.canPlan())return;let files=[],source=null;
 ui.c.modal('Créer une demande depuis un e-mail',`<p>Importez l’e-mail du syndic et ses pièces utiles. Vous vérifierez la fiche avant enregistrement. Aucun rendez-vous ne sera créé automatiquement.</p><button type="button" id="serviceOutlook">Ouvrir ma boîte Outlook</button><section id="serviceMailbox"></section><label>Ou collez l’e-mail / l’ordre de service<textarea id="serviceText" rows="7"></textarea></label><label>Ordre de service joint (PDF / image)<input id="serviceFiles" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp"></label><p id="serviceFileNames"></p><p>Le texte et les pièces sélectionnées sont envoyés à l’IA lors de la lecture.</p><button type="button" id="serviceRead">Lire et préparer la demande</button><p id="serviceStatus" role="status"></p><div id="serviceReview"></div>`);
 const $=id=>document.getElementById(id),host=$('serviceReview'),status=$('serviceStatus');const fileNames=()=>{$('serviceFileNames').textContent=files.map(f=>f.name).join(' · ');};
 const mailbox=mountOutlook({host:$('serviceMailbox'),purpose:'service',authorize:async()=>{if(!ui.canPlan())throw Error('Accès réservé à la gestion des demandes.');},download:ui.c.download,onSelect:()=>{files=[];fileNames();},onAttachment:async file=>{if(file.size>10000000||files.length>=6)throw Error('Maximum six pièces, 10 Mo par pièce.');files.push(file);fileNames();},onImport:async(text,message)=>{$('serviceText').value=text;source={id:message.id,subject:message.subject||'',from:message.from?.emailAddress?.address||'',receivedAt:message.receivedDateTime||''};}});
 $('serviceText').addEventListener('input',()=>{source=null;});$('serviceOutlook').onclick=()=>mailbox.show();$('serviceFiles').onchange=()=>{files=[...$('serviceFiles').files];fileNames();};
 $('serviceRead').onclick=async()=>{const b=$('serviceRead');b.disabled=true;host.replaceChildren();status.textContent='Lecture de la demande et des pièces…';const text=$('serviceText').value;const selected=[...files],mail=source;try{if(!text.trim()&&!selected.length)throw Error('Ajoutez un e-mail ou un ordre de service.');const images=await sourceImages(selected);const result=await ui.assistant.request('service_request',text||'Extraire la demande des pièces jointes.',{},images);if(!host.isConnected)return;if($('serviceText').value!==text)throw Error('Le texte a changé pendant la lecture. Relancez l’analyse.');const d=parseServiceRequest(result.text);
 host.innerHTML='<label>Type de demande<select id="serviceKind"><option value="intervention">Intervention / dépannage</option><option value="visit">Visite avant devis</option></select></label><p><strong>'+esc(d.title)+'</strong></p><p style="white-space:pre-wrap">'+esc(d.request)+'</p><h3>Client donneur d’ordre / cabinet</h3><p>'+esc(d.clientName||'À compléter')+'</p><p>'+esc(d.billingAddress||'Adresse du client à compléter')+'</p><p>'+esc(d.clientPhone)+' · '+esc(d.clientEmail)+'</p><h3>Lieu d’intervention</h3><p>'+esc(d.siteName||'Résidence / copropriété à compléter')+'</p><p>Adresse : '+esc(d.siteAddress||'À compléter')+'</p><p>Contact sur place : '+esc(d.siteContact)+' · '+esc(d.sitePhone)+'</p><p>'+esc(d.uncertainties)+'</p><p>La fiche suivante reste modifiable. Vérifiez les coordonnées et choisissez le client existant pour éviter un doublon.</p><button type="button" id="serviceContinue">Vérifier la fiche avant enregistrement</button>';$('serviceKind').value=d.kind||defaultKind;status.textContent='Lecture terminée. Aucun enregistrement effectué.';
 $('serviceContinue').onclick=async()=>{const kind=$('serviceKind').value,duplicate=mail?.id&&[...ui.data.interventions,...ui.data.visits].find(r=>r.sourceEmail?.id===mail.id);if(duplicate){status.textContent='Cet e-mail a déjà été importé : '+duplicate.number+'. Ouvrez la fiche existante.';return;}const seed={...d,billingAgreement:d.reference,sourceEmail:{...mail,text},request:[d.request,d.reference?'Référence OS : '+d.reference:'',d.uncertainties?'À vérifier : '+d.uncertainties:''].filter(Boolean).join('\n')};pending.set(seed,selected);if(kind==='visit')await ui.editVisit(null,seed);else await ui.editIntervention(null,seed);};
 }catch(e){status.textContent=e.message;}finally{b.disabled=false;}};
}
export function seedServiceForm(ui,record,seed,prefix){if(!seed)return;for(const k of ['title','request','siteName','siteAddress','siteContact','sitePhone','siteEmail','siteAccess','billingAgreement','sourceEmail'])if(seed[k]!=null)record[k]=seed[k];pending.set(record,pending.get(seed)||[]);
 const $=s=>document.getElementById(prefix+s);$('Mode').value='new';$('Mode').dispatchEvent(new Event('change',{bubbles:true}));for(const [key,value]of [['Kind','Syndic'],['Name',seed.clientName],['Phone',seed.clientPhone],['Email',seed.clientEmail],['Address',seed.billingAddress]])if($(key))$(key).value=value||'';
 const fields=prefix==='i'?{SiteName:'siteName',SiteAddress:'siteAddress',SiteContact:'siteContact',SitePhone:'sitePhone',SiteEmail:'siteEmail',Access:'siteAccess',Title:'title',Request:'request',Agreement:'billingAgreement'}:{SiteName:'siteName',MeetingAddress:'siteAddress',Contact:'siteContact',ContactPhone:'sitePhone',ContactEmail:'siteEmail',Access:'siteAccess',Req:'request'};for(const[k,v]of Object.entries(fields))if($(k))$(k).value=record[v]||'';
}
export async function saveServiceDocuments(ui,record,kind){const files=pending.get(record);if(!files?.length)return;const g=ui.c.graph,system=await g.folder('root','_OPUS_SYSTEM'),base=await g.folder(system.id,'ORDRES_SERVICE'),folder=await g.folder(base.id,record.id);record.sourceDocuments||=[];
 while(files.length){const file=files[0];const item=await g.upload(folder.id,file.name,file);record.sourceDocuments.push({id:item.id,name:item.name});files.shift();await ui.save(kind);}pending.delete(record);}
export function needsAppointment(r){return !r.plannedStart&&!r.archivedAt&&!['annulee','terminee','facturee','convertie','cancelled'].includes(r.status);}
export function appointmentButton(r,kind){return needsAppointment(r)?'<button type="button" class="danger" data-fix-appointment="'+esc(r.id)+'" data-kind="'+kind+'">Fixer un rendez-vous</button>':'';}
export function bindAppointmentButtons(ui,root){root.querySelectorAll('[data-fix-appointment]').forEach(b=>b.onclick=()=>{const kind=b.dataset.kind,r=ui.data[kind]?.find(x=>x.id===b.dataset.fixAppointment);if(!r)return;const client=ui.clientById(r.clientId),phone=String(r.sitePhone??(kind==='visits'?r.phone:'')??'').trim(),tel=phone.replace(/[^+\d]/g,''),email=String(r.siteEmail??(kind==='visits'?r.email:'')??'').trim();ui.c.modal('Fixer un rendez-vous',`<p><strong>Client donneur d’ordre :</strong> ${esc(r.clientName||client?.name||'À compléter')}</p><p><strong>Résidence / copropriété :</strong> ${esc(r.siteName||'Non renseignée')}</p><p><strong>Adresse d’intervention :</strong> ${esc(r.siteAddress||'À compléter')}</p><p style="white-space:pre-wrap"><strong>Objet de la demande :</strong> ${esc(r.request||r.title||'À compléter')}</p><h3>Personne à contacter pour le rendez-vous</h3><p>${esc(r.siteContact||'Nom du contact à compléter')}</p><p>${tel?'<a class="button" href="tel:'+esc(tel)+'">Appeler '+esc(phone)+'</a>':'Téléphone du contact non renseigné. Vérifiez l’ordre de service et complétez la fiche.'}</p><p>${email?'<a href="mailto:'+esc(encodeURIComponent(email))+'">'+esc(email)+'</a>':'E-mail du contact non renseigné.'}</p><p style="white-space:pre-wrap"><strong>Accès / autres coordonnées utiles :</strong> ${esc(r.siteAccess||'Non précisés')}</p>${ui.canPlan()?'<button type="button" id="correctAppointmentContact">Corriger le contact à appeler</button><button type="button" id="setAppointmentDate">Renseigner la date convenue</button>':'<p>Transmettez la date convenue ou les coordonnées manquantes au bureau.</p>'}`);const edit=()=>kind==='visits'?ui.editVisit(r):ui.editIntervention(r);const correct=document.getElementById('correctAppointmentContact');if(correct)correct.onclick=edit;const dateButton=document.getElementById('setAppointmentDate');if(dateButton)dateButton.onclick=()=>openAppointmentEditor(ui,r,kind);});}
export function mountServiceSources(ui,r,form){if(!form||!r.sourceEmail&&!r.sourceDocuments?.length)return;const box=document.createElement('details');const title=document.createElement('summary');title.textContent='Demande d’origine / ordre de service';box.append(title);const text=document.createElement('pre');text.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';text.textContent=r.sourceEmail?.text||'';box.append(text);for(const f of r.sourceDocuments||[]){const b=document.createElement('button');b.type='button';b.textContent=f.name;b.onclick=()=>ui.c.openAlertDocument(f).catch(e=>ui.c.toast(e.message));box.append(b);}form.before(box);}

export async function saveAppointment(ui,r,kind,{date,start,end,teamIds}){
 if(!ui.canPlan())throw Error('Planification réservée au bureau et aux chefs de chantier.');
 if(!['visits','interventions'].includes(kind)||!date||!start||!end)throw Error('Renseignez la date et les horaires.');
 const id=r.id;
 // A warm-start snapshot is only for consultation. Verify the connection and
 // reload real records without replacing the user's date/team form.
 await ui.c.prepareAppointmentWrite?.();
 r=ui.data[kind]?.find(row=>row.id===id);
 if(!r)throw Error('Cette fiche n’est plus disponible. Le rendez-vous n’a pas été enregistré.');
 if(!ui.canPlan())throw Error('Planification réservée au bureau et aux chefs de chantier.');
 if(r.appointmentReplanPending)await finishAppointmentReplan(ui,r,kind);
 if(!Array.isArray(teamIds)||teamIds.some(id=>!ui.data.people?.some(p=>p.id===id&&p.active!==false)))throw Error('L’équipe a changé. Choisissez des intervenants disponibles avant d’enregistrer.');
 return withCalendarHistory(ui,'Modifier la date et l’équipe du rendez-vous',async()=>{
 const eventKind=kind==='visits'?'visit':'intervention',linked=ui.data.events.find(e=>e.kind===eventKind&&e.linkId===r.id);
 ui.validateScheduling(date,start,end,teamIds,linked?.id||'',false,true);
 const before=structuredClone(r),next={plannedStart:ui.toISO(date+'T'+start),plannedEnd:ui.toISO(date+'T'+end),teamIds:[...teamIds],teamSize:Math.max(1,teamIds.length),updatedAt:new Date().toISOString()};
 if(kind==='interventions')next.plannedWeekends=[0,6].includes(new Date(date+'T12:00:00').getDay());
 if(!['en_cours','terminee','facturee','convertie','annulee'].includes(r.status))next.status='planifiee';
 Object.assign(r,next);
 try{await ui.save(kind);}catch(e){for(const k of Object.keys(next)){if(Object.hasOwn(before,k))r[k]=before[k];else delete r[k];}throw e;}
 try{await ui.upsertLinkedEvent(eventKind,r);}catch(e){throw Error('La date est enregistrée dans la fiche, mais le calendrier n’a pas confirmé le créneau. Réessayez pour terminer la planification : '+e.message);}
 });
}

const appointmentKind=kind=>kind==='visits'?'visit':'intervention';
function canChangeAppointment(ui,r,kind){return !!ui.canPlan()&&['visits','interventions'].includes(kind)&&!r.projectId&&!r.quoteNumber&&!r.convertedProjectId&&!r.archivedAt&&!['annulee','cancelled','terminee','facturee','convertie'].includes(r.status);}
function assertNoActualHours(ui,r,kind){
 const linked=[...(ui.data.events||[]),...planningOriginals(ui.data.events||[])].filter(e=>e.kind===appointmentKind(kind)&&e.linkId===r.id);
 const rows=[r,...(r.reportItems||[]),...(r.visitTasks||[]),...linked];
 if(rows.some(x=>x.actualStart||x.actualEnd||x.startedAt||x.endedAt))throw Error('Des horaires réalisés sont enregistrés. Conservez ce passage et faites vérifier sa replanification au bureau.');
}
export async function finishAppointmentReplan(ui,r,kind){
 if(!canChangeAppointment(ui,r,kind)||!r.appointmentReplanPending||r.plannedStart||r.plannedEnd)throw Error('Cette remise à planifier ne peut plus être poursuivie. Actualisez la fiche.');
 assertNoActualHours(ui,r,kind);
 const before=ui.data.events,linked=planningOriginals(before).filter(e=>e.kind===appointmentKind(kind)&&e.linkId===r.id);
 if(linked.length){
  ui.data.events=reassignPlanning(before,[],linked.map(e=>e.id),ui.data.people||[]);
  try{await ui.save('events');}catch(error){ui.data.events=before;throw Error('La fiche est à replanifier, mais l’ancien créneau reste à retirer du planning. Réessayez : '+error.message);}
 }
 r.appointmentReplanPending=false;
 try{await ui.save(kind);}catch(error){r.appointmentReplanPending=true;throw Error('L’ancien créneau est retiré. Réessayez pour confirmer la remise à planifier : '+error.message);}
}
export async function unplanAppointment(ui,record,kind){
 if(!canChangeAppointment(ui,record,kind))throw Error('La replanification est réservée au bureau et aux chefs de chantier, pour les fiches en cours.');
 const signature=row=>JSON.stringify([row.plannedStart||'',row.plannedEnd||'',[...(row.teamIds||[])].sort()]);
 const id=record.id,expected=signature(record);await ui.c.prepareAppointmentWrite?.();
 const r=ui.data[kind]?.find(row=>row.id===id);
 if(!r||!canChangeAppointment(ui,r,kind))throw Error('La fiche a changé. Aucun rendez-vous n’a été retiré.');
 if(signature(r)!==expected)throw Error('Le rendez-vous a été modifié sur un autre appareil. Vérifiez sa nouvelle date et son équipe avant de le remettre à planifier.');
 assertNoActualHours(ui,r,kind);
 return withCalendarHistory(ui,'Remettre le rendez-vous à planifier',async()=>{
  if(r.appointmentReplanPending)return finishAppointmentReplan(ui,r,kind);
  if(!r.plannedStart&&!r.plannedEnd&&!planningOriginals(ui.data.events).some(e=>e.kind===appointmentKind(kind)&&e.linkId===id))return;
  const before={plannedStart:r.plannedStart,plannedEnd:r.plannedEnd,status:r.status,appointmentReplanPending:r.appointmentReplanPending,updatedAt:r.updatedAt};
  const had=new Set(Object.keys(before).filter(key=>Object.hasOwn(r,key)));
  Object.assign(r,{plannedStart:'',plannedEnd:'',status:'a_planifier',appointmentReplanPending:true,updatedAt:new Date().toISOString()});
  try{await ui.save(kind);}catch(error){for(const key of Object.keys(before)){if(had.has(key))r[key]=before[key];else delete r[key];}throw error;}
  await finishAppointmentReplan(ui,r,kind);
 });
}
export function mountAppointmentActions(ui,r,kind,form){
 if(!form||!canChangeAppointment(ui,r,kind))return;
 const bar=document.createElement('section');bar.className='quickReport';bar.dataset.appointmentActions=kind;
 bar.innerHTML=`<div class="actionRow"><button type="button" data-edit-appointment>${r.plannedStart?'Modifier la date / l’équipe':'Fixer un rendez-vous'}</button>${r.plannedStart||r.plannedEnd||r.appointmentReplanPending?`<button type="button" class="danger" data-unplan-appointment>${r.appointmentReplanPending?'Terminer la remise à planifier':'Remettre à planifier'}</button>`:''}</div>${r.appointmentReplanPending?'<p role="status">Remise à planifier en attente de confirmation : l’ancien créneau doit être vérifié.</p>':''}`;
 form.before(bar);
 const checkpoint=async()=>{if(ui.activeReportRecovery?.form===form)await ui.activeReportRecovery.flush(true);};
 bar.querySelector('[data-edit-appointment]').onclick=async()=>{try{await checkpoint();openAppointmentEditor(ui,r,kind);}catch(error){ui.c.toast(error.message);}};
 const reset=bar.querySelector('[data-unplan-appointment]');if(!reset)return;
 reset.onclick=async()=>{
  try{await checkpoint();}catch(error){ui.c.toast(error.message);return;}
  ui.c.modal('Remettre le rendez-vous à planifier',`<p><strong>${esc(r.number||'')} · ${esc(r.clientName||'')}</strong></p><p>L’ancien créneau sera retiré du planning. La fiche, le client, les coordonnées, les photos et les notes seront conservés. Le bouton « Fixer un rendez-vous » réapparaîtra.</p><form id="appointmentReplan"><p role="status" id="appointmentReplanStatus"></p><button type="submit" class="danger">Confirmer la remise à planifier</button><button type="button" data-back-appointment>Retour à la fiche</button></form>`);
  const editor=document.getElementById('appointmentReplan'),status=document.getElementById('appointmentReplanStatus');
  editor.querySelector('[data-back-appointment]').onclick=()=>kind==='visits'?ui.openVisit(r.id):ui.openIntervention(r.id);
  editor.onsubmit=async event=>{
   event.preventDefault();if(editor.dataset.busy)return;editor.dataset.busy='1';const button=editor.querySelector('[type=submit]');button.disabled=true;status.textContent='Remise à planifier et libération du créneau…';
   try{await unplanAppointment(ui,r,kind);ui.c.toast('Fiche conservée. Rendez-vous à fixer et ancien créneau retiré.');if(editor.isConnected){document.getElementById('modal')?.close?.();if(kind==='visits'){ui.visitView='active';await ui.renderVisits();}else{ui.interventionView='current';await ui.renderInterventions();}}}
   catch(error){status.textContent=error.message;}
   finally{delete editor.dataset.busy;button.disabled=false;}
  };
 };
}
export function openAppointmentEditor(ui,r,kind){if(!ui.canPlan())return;
 const current=ui.localDT(r.plannedStart),end=ui.localDT(r.plannedEnd);
 ui.c.modal('Date et équipe du rendez-vous',`<p>${esc(r.clientName||r.number)} · ${esc(r.siteAddress||'')}</p><form id="appointmentOnly"><label>Date<input id="appointmentDate" type="date" value="${esc(current.slice(0,10))}" required></label><div class="formGrid"><label>Début<input id="appointmentStart" type="time" value="${esc(current.slice(11,16)||'09:00')}" required></label><label>Fin<input id="appointmentEnd" type="time" value="${esc(end.slice(11,16)||'10:00')}" required></label></div><fieldset><legend>Équipe</legend>${(ui.data.people||[]).filter(p=>p.active!==false||(r.teamIds||[]).includes(p.id)).map(p=>`<label class="inline"><input type="checkbox" name="appointmentPerson" value="${esc(p.id)}" ${(r.teamIds||[]).includes(p.id)?'checked':''}>${esc(p.name)}</label>`).join('')||'<p>Aucun membre disponible dans la liste du personnel.</p>'}</fieldset><p role="status" id="appointmentStatus"></p><button type="submit">Enregistrer le rendez-vous</button></form>`);
 bindCalendarDateNotice(ui,document.getElementById('appointmentDate'));
 const form=document.getElementById('appointmentOnly'),status=document.getElementById('appointmentStatus');form.onsubmit=async e=>{
  e.preventDefault();if(form.dataset.busy)return;form.dataset.busy='1';
  const values={date:form.querySelector('#appointmentDate').value,start:form.querySelector('#appointmentStart').value,end:form.querySelector('#appointmentEnd').value,teamIds:[...form.querySelectorAll('[name=appointmentPerson]:checked')].map(p=>p.value)};
  const controls=[...form.querySelectorAll('input,button')].filter(control=>!control.disabled);controls.forEach(control=>control.disabled=true);
  status.textContent='Vérification et enregistrement du rendez-vous…';
  try{await saveAppointment(ui,r,kind,values);ui.c.toast('Rendez-vous enregistré.');if(form.isConnected){document.getElementById('modal')?.close?.();if(kind==='visits')await ui.renderVisits();else await ui.renderInterventions();}}
  catch(error){status.textContent=error.message;}
  finally{delete form.dataset.busy;controls.forEach(control=>control.disabled=false);}
 };
}
