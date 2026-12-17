import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {OpsUI} from '../lib/ops-ui.js';
import {openCoordinateEditor} from '../lib/client-coordinate-editor.js';
import {mountClientCompletion} from '../lib/client-completion.js';
import {editReception} from '../lib/reception.js';
import {installAddressSuggestions} from '../lib/address-suggestions.js';
import {planSheetClient,saveSheetClient} from '../lib/sheet-client.js';

const sheet={
  client:'Société Démo',clientDetail:'Service technique',billingAddress:'1 rue Fictive\n00000 Ville',
  clientPhone:'0100000000',clientEmail:'bureau@example.org',clientContact:'Service achat',
  siret:'123 456 789 00012',vat:'FR00123456789',reference:'BC-TEST',
  siteName:'Atelier A',adresse:'2 rue Fictive\n00000 Ville',contact:'Gardien',
  telephone:'0200000000',email:'site@example.org',chantier:'Pose de prises',name:'Dossier test'
};
function office(clients=[]){
  return {
    data:{clients},writes:[],c:{isAdmin:()=>true,prepareAppointmentWrite:()=>assert.fail('rechargement inattendu')},
    async save(kind){this.writes.push(kind);}
  };
}
const known={id:'c',name:'SOCIETE DEMO',billingAddress:'1, rue Fictive 00000 Ville',sites:[]};

test('aperçu sans écriture puis création distincte du client et du site, reprise idempotente',async()=>{
  const ui=office(),plan=planSheetClient(ui.data.clients,sheet);
  assert.equal(plan.action,'create');
  assert.equal(ui.data.clients.length,0);
  const ids=await saveSheetClient(ui,sheet,{},plan);
  assert.match(ids.clientId,/^cli_/);
  assert.match(ids.siteId,/^site_/);
  const [client]=ui.data.clients;
  assert.equal(client.id,ids.clientId);
  assert.equal(client.name,sheet.client);
  assert.equal(client.billingAddress,sheet.billingAddress);
  assert.equal(client.clientDetail,sheet.clientDetail);
  assert.equal(client.clientContact,sheet.clientContact);
  assert.equal(client.phone,sheet.clientPhone);
  assert.equal(client.email,sheet.clientEmail);
  assert.equal(client.siret,'12345678900012');
  assert.equal(client.vat,sheet.vat);
  assert.equal(client.reference,undefined);
  assert.deepEqual(client.sites,[{id:ids.siteId,name:sheet.siteName,address:sheet.adresse,
    contact:sheet.contact,phone:sheet.telephone,email:sheet.email}]);
  assert.equal(planSheetClient(ui.data.clients,sheet).action,'link');
  assert.deepEqual(await saveSheetClient(ui,sheet,{},plan),ids);
  assert.deepEqual(await saveSheetClient(ui,sheet,ids),ids);
  assert.deepEqual(ui.writes,['clients']);
});

test('aucune coordonnée inventée ou transférée depuis le chantier',async()=>{
  const ui=office(),input={client:sheet.client,adresse:sheet.adresse,contact:sheet.contact,
    telephone:sheet.telephone,email:sheet.email,chantier:sheet.chantier,name:sheet.name};
  const ids=await saveSheetClient(ui,input);
  const [client]=ui.data.clients;
  assert.equal(client.sites[0].name,'');
  assert.equal(client.sites[0].phone,input.telephone);
  assert.equal(client.billingAddress,'');
  assert.equal(client.phone,'');
  assert.equal(client.email,'');
  assert.deepEqual(await saveSheetClient(ui,input),ids);
  assert.deepEqual(ui.writes,['clients']);
  assert.equal(planSheetClient([],{...input,client:''}).action,'none');
  assert.deepEqual(await saveSheetClient(ui,{adresse:input.adresse}),{});
});

test('SIRET unique, nom affiché conservé et ajout d’un autre site sans altérer le premier',async()=>{
  const before={...known,name:'Nom vérifié',siret:'12345678900012',category:'Société',phone:'numéro vérifié',
    sites:[{id:'a',name:'Atelier B',address:'3 rue Fictive',access:'code vérifié'}]};
  const ui=office([before]),snapshot=structuredClone(before);
  const plan=planSheetClient(ui.data.clients,sheet);
  assert.equal(plan.action,'update');
  assert.equal(plan.clientId,before.id);
  const ids=await saveSheetClient(ui,sheet,{},plan);
  const [client]=ui.data.clients;
  assert.deepEqual(before,snapshot);
  assert.deepEqual(client.sites[0],before.sites[0]);
  assert.equal(client.sites[1].id,ids.siteId);
  assert.equal(client.sites.length,2);
  assert.equal(client.category,before.category);
  assert.equal(client.name,before.name);
  assert.equal(client.billingAddress,before.billingAddress);
  assert.equal(client.phone,before.phone);
  assert.equal(client.email,sheet.clientEmail);
  assert.deepEqual(await saveSheetClient(ui,sheet),ids);
  assert.deepEqual(ui.writes,['clients']);
});

test('homonymes départagés par l’adresse et sites au même numéro départagés par leur nom',async()=>{
  const other={...known,id:'other',billingAddress:'40 rue Fictive'};
  const place={address:'2 Rue Fictive, 00000 Ville',phone:'déjà vérifié'};
  const sites=[{...place,id:'a',name:'Atelier A'},{...place,id:'b',name:'Atelier B'}];
  const ui=office([other,{...known,sites}]);
  assert.deepEqual(await saveSheetClient(ui,sheet),{clientId:'c',siteId:'a'});
  const [,client]=ui.data.clients;
  assert.equal(ui.data.clients[0],other);
  assert.equal(client.sites.length,2);
  assert.equal(client.sites[0].phone,place.phone);
  assert.equal(client.sites[0].email,sheet.email);
  assert.equal(client.sites[1],sites[1]);
  assert.equal(client.siret,'12345678900012');
  assert.deepEqual(ui.writes,['clients']);
});

test('lien préalable explicite, sans attribuer le téléphone à un autre contact',async()=>{
  const site={id:'s',name:sheet.siteName,address:sheet.adresse,contact:'Régie'};
  const ui=office([{...known,id:'autre'},{...known,sites:[site],clientContact:'Accueil'}]);
  const ids={clientId:'c',siteId:'s'};
  assert.deepEqual(await saveSheetClient(ui,sheet,ids),ids);
  const client=ui.data.clients[1];
  assert.equal(client.phone,undefined);
  assert.equal(client.email,undefined);
  assert.deepEqual(client.sites,[site]);
  assert.equal(client.clientContact,'Accueil');
});

test('plusieurs sites sans rue restent au chantier, un site nommé peut être complété ensuite',async()=>{
  const ui=office([known]);
  const input={...sheet,adresse:'',siteName:'',siteNotes:'Atelier A\nAtelier B\nAtelier C'};
  assert.deepEqual(await saveSheetClient(ui,input),{clientId:'c',siteId:''});
  assert.deepEqual(ui.data.clients[0].sites,[]);
  const ids=await saveSheetClient(ui,{...sheet,adresse:''});
  assert.ok(ids.siteId);
  assert.deepEqual(await saveSheetClient(ui,sheet),ids);
  assert.equal(ui.data.clients[0].sites.length,1);
  assert.equal(ui.data.clients[0].sites[0].address,sheet.adresse);
});

test('nom seul, identifiants incompatibles, clients ou sites ambigus ne provoquent aucune fusion',async()=>{
  const sites=['a','b'].map(id=>({id,address:sheet.adresse}));
  const registered={...known,siret:'12345678900012'};
  for(const [clients,input,meta] of [
    [[known],{client:known.name}],
    [[known],{...sheet,billingAddress:'Autre adresse'}],
    [[known,{...known,id:'b'}],sheet],
    [[registered,{...registered,id:'b'}],sheet],
    [[known,{...registered,id:'b',name:'Autre client'}],sheet],
    [[registered],{...sheet,siret:'12345678900034'}],
    [[{...known,sites}],sheet],
    [[known],sheet,{clientId:'supprimé'}],
    [[known],sheet,{clientId:'c',siteId:'absent'}],
    [[{...known,sites:[{id:'a',address:'Adresse différente'}]}],sheet,{clientId:'c',siteId:'a'}],
    [[{...known,sites:[{id:'a',address:sheet.adresse,name:'Atelier B'}]}],sheet,{clientId:'c',siteId:'a'}],
    [[{...known,sites:[{id:'a',address:sheet.adresse},{id:'b',name:sheet.siteName}]}],sheet],
    [[known,{...registered,id:'b'}],sheet,{clientId:'c'}],
    [[known],{...sheet,client:'Autre client'},{clientId:'c'}]
  ]){
    const ui=office(clients),plan=planSheetClient(clients,input,meta);
    assert.equal(plan.action,'ambiguous');
    assert.deepEqual(await saveSheetClient(ui,input,meta,plan),{});
    assert.deepEqual(await saveSheetClient(ui,input,meta),{});
    assert.equal(ui.data.clients,clients);
    assert.deepEqual(ui.writes,[]);
  }
});

test('réessayer après une création confirmée sans adresse réutilise la fiche du même aperçu uniquement',async()=>{
  const ui=office(),input={client:sheet.client,siteName:sheet.siteName};
  const plan=planSheetClient(ui.data.clients,input);
  const ids=await saveSheetClient(ui,input,{},plan);
  ui.data.clients=structuredClone(ui.data.clients);
  assert.deepEqual(await saveSheetClient(ui,input,{},plan),ids);
  assert.deepEqual(ui.writes,['clients']);
  assert.equal(planSheetClient(ui.data.clients,input).action,'ambiguous');
  ui.data.clients=[];
  await assert.rejects(saveSheetClient(ui,input,{},plan),/changé/);
});

test('droits du Bureau et cible de l’aperçu revérifiés avant sauvegarde',async()=>{
  const ui=office([known]),plan=planSheetClient(ui.data.clients,sheet);
  ui.c.isAdmin=()=>false;
  await assert.rejects(saveSheetClient(ui,sheet,{},plan),/administrateur/);
  ui.c.isAdmin=()=>true;
  ui.data.clients=[{...known,id:'remplacement'}];
  await assert.rejects(saveSheetClient(ui,sheet,{},plan),/changé/);
  ui.data.clients=[];
  await assert.rejects(saveSheetClient(ui,sheet,{},plan),/changé/);
  assert.deepEqual(ui.writes,[]);
});

test('échec de création ou de mise à jour, restauration complète puis nouvelle tentative',async()=>{
  for(const before of [[],[{...known,sites:[{id:'a',address:sheet.adresse}]}]]){
    const ui=office(before),snapshot=structuredClone(before),plan=planSheetClient(before,sheet);
    const save=ui.save;
    ui.save=async()=>{throw Error('interruption');};
    await assert.rejects(saveSheetClient(ui,sheet,{},plan),/interruption/);
    assert.equal(ui.data.clients,before);
    assert.deepEqual(ui.data.clients,snapshot);
    ui.save=save;
    const ids=await saveSheetClient(ui,sheet,{},plan);
    assert.deepEqual(await saveSheetClient(ui,sheet,{},plan),ids);
    assert.equal(ui.data.clients.length,1);
    assert.equal(ui.data.clients[0].sites.length,1);
    assert.deepEqual(ui.writes,['clients']);
  }
});

const byId=id=>document.getElementById(id);
const submit=id=>byId(id).onsubmit({preventDefault(){}});
function forms(t){
  const dom=new JSDOM('<div id="clientList"></div><dialog id="modal"></dialog>',{url:'https://test.example.org'});
  const previous=new Map(['window','document','localStorage','Event'].map(k=>[k,globalThis[k]]));
  for(const key of previous.keys())globalThis[key]=dom.window[key];
  t.after(()=>{
    dom.window.close();
    for(const [key,value] of previous){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}
  });
  const dialog=byId('modal');
  dialog.close=()=>dialog.removeAttribute('open');
  const ui=new OpsUI({graph:{},getUser:()=>({displayName:'Bureau'}),getConfig:()=>({}),getCatalog:()=>({projects:[]}),
    isAdmin:()=>true,toast(){},modal:(_,html)=>{dialog.innerHTML=html;dialog.setAttribute('open','');}});
  ui.save=async()=>{};
  ui.saveWithFeedback=async(_,__,work)=>work();
  ui.assistant={languageSelectHtml:()=>'',toolsHtml:()=>'',bind(){}};
  ui.renderVisits=async()=>{};
  ui.upsertLinkedEvent=async()=>{};
  return ui;
}

test('Bureau, modification des données importées et conservation des lignes en ajoutant un site',async t=>{
  const ui=forms(t),input={...sheet,clientDetail:'Service\n</textarea><img src=x>'};
  await saveSheetClient(ui,input);
  const [original]=ui.data.clients;
  original.sites[0].access='Code vérifié';
  ui.renderClientList();
  const list=byId('clientList');
  for(const value of [original.siret,original.vat,input.clientContact,input.clientDetail,input.siteName]){
    assert.ok(list.textContent.includes(value));
  }
  await ui.editClient(original);
  assert.equal(document.querySelector('img'),null);
  assert.equal(byId('cBilling').value,sheet.billingAddress);
  assert.equal(byId('cDetail').value,input.clientDetail);
  assert.equal(byId('cContact').value,input.clientContact);
  assert.equal(byId('cSiret').value,original.siret);
  assert.equal(byId('cVat').value,input.vat);
  byId('cDetail').value='Agence\nService travaux';
  byId('cContact').value='Secrétariat';
  byId('cSiret').value='12345678900034';
  byId('cVat').value='FR99123456789';
  const address=document.querySelector('[data-s="address"]');
  assert.equal(address.value,sheet.adresse);
  const stop=installAddressSuggestions(document,()=>assert.fail('appel réseau inattendu'));
  address.focus();
  assert.ok(document.querySelector('.addressSuggestions'));
  stop();
  address.value='4 rue Fictive\n00000 Ville';
  byId('addSite').click();
  document.querySelector('[data-i="1"][data-s="address"]').value='5 rue Fictive\n00000 Ville';
  await submit('clientForm');
  const [saved]=ui.data.clients;
  assert.equal(saved.clientDetail,'Agence\nService travaux');
  assert.equal(saved.clientContact,'Secrétariat');
  assert.equal(saved.siret,'12345678900034');
  assert.equal(saved.vat,'FR99123456789');
  assert.equal(saved.billingAddress,sheet.billingAddress);
  assert.equal(saved.sites[0].access,'Code vérifié');
  assert.equal(saved.sites[0].address,'4 rue Fictive\n00000 Ville');
  assert.equal(saved.sites[1].address,'5 rue Fictive\n00000 Ville');
  assert.equal(original.sites[0].address,sheet.adresse);
  await ui.editClient(saved);
  assert.equal(document.querySelector('[data-s="address"]').value,saved.sites[0].address);
});

for(const kind of ['visits','interventions'])test('adresses sur plusieurs lignes dans '+kind,async t=>{
  const ui=forms(t),ids=await saveSheetClient(ui,sheet);
  const visit=kind==='visits',prefix=visit?'v':'i';
  const open=record=>visit?ui.editVisit(record):ui.editIntervention(record);
  const address=visit?'vMeetingAddress':'iSiteAddress';
  await open();
  byId(prefix+'Address').value=sheet.billingAddress;
  assert.equal(byId(prefix+'Address').value,sheet.billingAddress);
  byId(prefix+'Client').value=ids.clientId;
  byId(prefix+'Client').dispatchEvent(new Event('change'));
  const details=byId(prefix+'ClientContact').textContent;
  assert.ok(details.includes(sheet.clientContact));
  assert.ok(!details.includes(sheet.vat));
  byId(visit?'vCopySiteAddress':'iCopyClientAddress').click();
  assert.equal(byId(address).value,sheet.billingAddress);
  byId(prefix+'Site').value=ids.siteId;
  byId(prefix+'Site').dispatchEvent(new Event('change'));
  assert.equal(byId(address).value,sheet.adresse);
  byId(visit?'vReq':'iTitle').value=sheet.chantier;
  await submit(visit?'visitForm':'intForm');
  const [record]=ui.data[kind];
  assert.equal(record.billingAddress,sheet.billingAddress);
  assert.equal(record.siteAddress,sheet.adresse);
  assert.equal(record.sitePhone,sheet.telephone);
  await open(record);
  assert.equal(byId(address).value,sheet.adresse);
  if(!visit){
    assert.equal(byId('iBilling').value,sheet.billingAddress);
    editReception(ui);
    byId('rSource').value='intervention|'+record.id;
    await byId('rSource').onchange();
    assert.equal(byId('rAddress').value,sheet.adresse);
  }
});

test('corriger un téléphone de visite préserve les deux adresses multilignes',async t=>{
  const ui=forms(t),ids=await saveSheetClient(ui,sheet);
  const visit={...ids,id:'v',siteAddress:sheet.adresse,siteContact:sheet.contact,sitePhone:sheet.telephone};
  ui.data.visits=[visit];
  openCoordinateEditor(ui,visit.id,'visits');
  assert.equal(byId('coords-billingAddress').value,sheet.billingAddress);
  byId('coords-sitePhone').value='0300000000';
  await submit('coordinateForm');
  assert.equal(ui.data.clients[0].billingAddress,sheet.billingAddress);
  assert.equal(visit.sitePhone,'0300000000');
  byId('modal').innerHTML='<form id="finishVisit"></form>';
  mountClientCompletion(ui,visit,'visits');
  assert.equal(byId('cc-billingAddress').value,sheet.billingAddress);
  assert.equal(byId('cc-siteAddress').value,sheet.adresse);
});
