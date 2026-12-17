export {sheetRows,parseSheet,readSheet} from './sheet-parser.js';
export const sheetVersion=2;
export const clientKeys=['client','clientDetail','billingAddress','clientContact','clientPhone','clientEmail','siret','vat'];
export const siteKeys=['siteName','adresse','siteNotes','contact','telephone','email'];
export const sheetKeys=['devis','name','chantier','reference','responsable',...siteKeys,...clientKeys];
// Only the client name and linked IDs are needed in shared project documents.
export function projectOnly(updated,original){
 for(const key of clientKeys.slice(1)){
  if(key in original)updated[key]=original[key];else delete updated[key];
 }
 return updated;
}
const clean=s=>String(s??'').trim();
const number=s=>clean(s).replace(/^0+(?=\d)/,'');
const comparable=s=>clean(s).normalize('NFD').toLowerCase().replace(/\p{M}/gu,'').replace(/[\s,.-]+/gu,' ').trim();
const different=(a,b)=>clean(a)&&clean(b)&&comparable(a)!==comparable(b);
export function checkDevis(meta,sheet){
 if(!number(sheet.devis)||number(meta.devis)&&number(meta.devis)!==number(sheet.devis)){
  throw Error('Le devis de la feuille ('+sheet.devis+') ne correspond pas au dossier ('+meta.devis+').');
 }
}

// A corrected client / site must never inherit someone else's contact information.
export function sheetInfo(meta,sheet,{replaceInfo=false,folderName=''}={}){
 checkDevis(meta,sheet);
 const next={...meta};
 const otherClient=different(meta.client,sheet.client)||different(meta.siret,sheet.siret);
 const otherSite=different(meta.adresse,sheet.adresse)||different(meta.siteName,sheet.siteName);
 for(const key of sheetKeys){
  if(!clean(sheet[key]))continue;
  const fallback=key==='name'&&!meta.contactVerified&&folderName&&meta.name===folderName;
  if(!replaceInfo){
   if(!fallback&&clean(meta[key]))continue;
   if(clientKeys.includes(key)&&(otherClient||['clientPhone','clientEmail'].includes(key)&&different(meta.clientContact,sheet.clientContact)))continue;
   if(siteKeys.includes(key)&&(otherSite||['telephone','email'].includes(key)&&different(meta.contact,sheet.contact)))continue;
  }
  next[key]=sheet[key];
 }
 return next;
}

export function mergeSheet(meta,sheet,source,options={}){
 const next=sheetInfo(structuredClone(meta),sheet,options);
 next.tasks=next.tasks||[];
 const index=new Map(next.tasks.filter(t=>t.sheetKey).map(t=>[t.sheetKey.replace(/^0+(?=\d)/,''),t]));
 for(const task of sheet.tasks){
  const key=sheet.devis+':'+task.code;
  const previous=index.get(number(key));
  const value={id:previous?.id||'sheet-'+sheet.devis+'-'+task.code,sheetKey:key,
   title:task.code+' - '+task.title,
   description:[task.description,task.quantity?'Quantité : '+task.quantity+' '+task.unit:''].filter(Boolean).join('\n'),
   status:previous?.status||'À faire',sheetSource:source};
  if(previous)Object.assign(previous,value);
  else {next.tasks.push(value);index.set(number(key),value);}
 }
 next.sheetImport={...source,devis:sheet.devis,date:sheet.sheetDate,parserVersion:sheetVersion,importedAt:new Date().toISOString()};
 next.sheetSummary=sheet.summary;
 return next;
}
