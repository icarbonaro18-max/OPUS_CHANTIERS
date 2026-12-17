import {saveClientDraft} from './client-contacts.js';
import {makeId} from './ops.js';

const clean=value=>String(value??'').trim();
const key=value=>clean(value).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const same=(a,b)=>!!key(a)&&key(a)===key(b);
const conflict=(a,b)=>!!key(a)&&!!key(b)&&!same(a,b);
const sitesOf=client=>Array.isArray(client?.sites)?client.sites:[];
// The project write may fail after the client write succeeded. Retain the link
// only for this preview, including for a new client without a SIRET or address.
const confirmed=new WeakMap();
function siret(value){
  const digits=clean(value).replace(/[\s.-]/g,'');
  return /^\d{14}$/.test(digits)&&!/^0+$/.test(digits)?digits:'';
}

// Both lookups return null for a new entry and false for an unsafe match.
function findClient(clients,info,address,meta){
  const identified=info.siret?clients.filter(c=>siret(c.siret)===info.siret):[];
  if(identified.length>1)return false;
  const names=clients.filter(c=>same(c.name,info.name));
  const matches=names.filter(c=>same(c.billingAddress,info.billingAddress)
    ||(!conflict(c.billingAddress,info.billingAddress)&&sitesOf(c).some(s=>same(s.address,address))));
  const byId=meta.clientId?clients.filter(c=>c.id===meta.clientId)
    :meta.siteId?clients.filter(c=>sitesOf(c).some(s=>s.id===meta.siteId)):[];
  if(meta.clientId||meta.siteId){
    if(byId.length!==1||identified.length&&identified[0]!==byId[0])return false;
    if(!identified.length&&(conflict(byId[0].name,info.name)||conflict(byId[0].billingAddress,info.billingAddress)))return false;
  }
  const known=byId[0]||identified[0];
  if(known){
    if(matches.length&&!matches.includes(known))return false;
    if(conflict(known.name,info.name)&&conflict(known.billingAddress,info.billingAddress))return false;
    return known;
  }
  if(!names.length)return null;
  return matches.length===1?matches[0]:false;
}

function findSite(client,place,siteId){
  const sites=sitesOf(client);
  // Older appointment forms used the client's name as a default site name.
  const incompatible=site=>conflict(site.name,place.name)&&!same(site.name,client.name);
  if(siteId){
    const linked=sites.filter(s=>s.id===siteId);
    if(linked.length!==1||conflict(linked[0].address,place.address)||incompatible(linked[0]))return false;
    return linked[0];
  }
  const addresses=sites.filter(s=>same(s.address,place.address));
  const names=sites.filter(s=>same(s.name,place.name));
  if(addresses.length){
    const exact=addresses.filter(s=>same(s.name,place.name));
    if(exact.length===1)return exact[0];
    if(addresses.length!==1)return false;
    if(names.length||incompatible(addresses[0]))return false;
    return addresses[0];
  }
  if(!names.length)return null;
  return names.length===1&&!conflict(names[0].address,place.address)?names[0]:false;
}

function additions(record,fields){
  return Object.fromEntries(Object.entries(fields).filter(([field,value])=>value&&!clean(record?.[field])));
}

const skip=(action,message)=>({action,message,clientId:'',siteId:''});
function resolve(clients,sheet,meta){
  if(!Array.isArray(clients))return skip('none','Base clients indisponible.');
  const info={
    name:clean(sheet.client),clientDetail:clean(sheet.clientDetail),billingAddress:clean(sheet.billingAddress),
    clientContact:clean(sheet.clientContact),phone:clean(sheet.clientPhone),email:clean(sheet.clientEmail),
    siret:siret(sheet.siret),vat:clean(sheet.vat)
  };
  if(!key(info.name))return skip('none','Aucun nom de client reconnu.');
  const place={
    name:clean(sheet.siteName),address:clean(sheet.adresse),contact:clean(sheet.contact),
    phone:clean(sheet.telephone),email:clean(sheet.email)
  };
  const client=findClient(clients,info,place.address,meta);
  if(client===false||client&&(!client.id||clients.filter(c=>c.id===client.id).length!==1
      ||info.siret&&clean(client.siret)&&info.siret!==siret(client.siret))){
    return skip('ambiguous','Client à vérifier au Bureau. Aucune fiche modifiée.');
  }
  const site=findSite(client,place,meta.siteId);
  if(site===false||site&&(!site.id||sitesOf(client).filter(s=>s.id===site.id).length!==1)){
    return skip('ambiguous','Site à vérifier au Bureau. Aucune fiche modifiée.');
  }
  const newSite=!site&&!!(key(place.address)||key(place.name));
  const clientFields=additions(client,info);
  const siteFields=additions(site,place);
  // Avoid assigning a second person's number or email to a verified contact.
  if(conflict(client?.clientContact,info.clientContact)){delete clientFields.phone;delete clientFields.email;}
  if(conflict(site?.contact,place.contact)){delete siteFields.phone;delete siteFields.email;}
  const changes=newSite||Object.keys(clientFields).length||site&&Object.keys(siteFields).length;
  const action=!client?'create':changes?'update':'link';
  const message=!client?(newSite?'Créer la fiche client et son site.':'Créer la fiche client.')
    :newSite?'Ajouter le site à la fiche client.':changes?'Compléter les champs vides de la fiche client.'
    :'Rattacher la fiche client existante sans la modifier.';
  return {action,message,clientId:client?.id||'',siteId:site?.id||'',client,site,newSite,clientFields,siteFields};
}

export function planSheetClient(clients,sheet,meta={}){
  const {action,message,clientId,siteId}=resolve(clients,sheet,meta);
  return {action,message,clientId,siteId};
}

export async function saveSheetClient(ui,sheet,meta={},plan){
  if(!(ui?.c?.isAdmin?.()??(ui?.role?.()==='admin')))throw Error('Import réservé à l’administrateur.');
  if(plan?.action==='none'||plan?.action==='ambiguous')return {};
  const previous=confirmed.get(plan);
  const current=resolve(ui.data.clients,sheet,{
    clientId:meta.clientId||previous?.clientId,
    siteId:meta.siteId||previous?.siteId
  });
  const {action,client,site,newSite,clientFields,siteFields}=current;
  // Re-evaluate the preview on the refreshed data. A retry may already be fully saved.
  const expected=previous||plan;
  if(expected&&((expected.clientId&&expected.clientId!==current.clientId)||(expected.siteId&&expected.siteId!==current.siteId)
    ||action!=='link'&&(action!==expected.action||current.siteId!==expected.siteId))){
    throw Error('La fiche client ou le site a changé. Relisez la feuille avant de confirmer.');
  }
  if(action==='ambiguous'||action==='none')return {};
  if(action==='link')return {clientId:client.id,siteId:current.siteId};
  const draft=client?{...client,...clientFields}
    :{id:makeId('cli'),createdAt:new Date().toISOString(),billingAddress:'',phone:'',email:'',sites:[],...clientFields};
  let siteId=current.siteId;
  if(newSite){
    siteId=makeId('site');
    draft.sites=[...sitesOf(client),{id:siteId,name:'',address:'',contact:'',phone:'',email:'',...siteFields}];
  }else if(site){
    draft.sites=client.sites.map(s=>s===site?{...s,...siteFields}:s);
  }
  await saveClientDraft(ui,draft);
  if(plan)confirmed.set(plan,{action:'link',clientId:draft.id,siteId});
  return {clientId:draft.id,siteId};
}
