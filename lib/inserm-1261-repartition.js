/* INSERM : classement des contrôles complémentaires, sans perdre les photos.
 * La répartition sépare les 12 remplacements du devis 1261 des 7 observations
 * ajoutées sur place (BAES 70 RDC + 71 à 76 au R-1) à l'Institut du Fer à Moulin.
 * Le dossier de vérification initiale 1240 reste strictement inchangé.
 */
export const INSERM_1240_PROJECT_ID='01VXF2LY27J5HAZP7ZFZE2HSMFVUA5DMHH';
export const INSERM_1261_IFM_RECORD='baes1261_feramoulin';
export const INSERM_R1_VERIF_RECORD='baesverif_ifm_r1_202612';
export const INSERM_R1_VERIF_REF='BAES-001240-FER-A-MOULIN-VERIF-COMPLEMENTAIRE-R1';
export const INSERM_R1_EXPECTED_WORK=[1,19,38,46,47,51,52,53,54,56,59,62];
export const INSERM_R1_SUPPLEMENT=[70,71,72,73,74,75,76];
export const INSERM_R1_NON_CONFORMES=[70,72,73];

function numeroBaes(b){
 const match=String(b?.repere||'').match(/(?:^|\s)(?:BAES|BARS)\s*0*(\d+)(?!\d)/i);
 return match?Number(match[1]):null;
}
export function repartitionFerAMoulin1261(payload){
 if(payload?.ref!=='BAES-001261-FER-A-MOULIN'||!Array.isArray(payload?.state?.baes))
  throw Error('Attestation de travaux du Fer à Moulin absente ou incorrecte.');
 const travaux=[],verification=[],autres=[];
 const work=new Set(INSERM_R1_EXPECTED_WORK),check=new Set(INSERM_R1_SUPPLEMENT);
 for(const b of payload.state.baes){
  const n=numeroBaes(b);
  if(work.has(n))travaux.push(b);
  else if(check.has(n))verification.push(b);
  else autres.push(b);
 }
 const unique=items=>new Set(items.map(numeroBaes)).size===items.length;
 if(travaux.length!==12||!unique(travaux)||
    INSERM_R1_EXPECTED_WORK.some(n=>!travaux.some(b=>numeroBaes(b)===n)))
  throw Error('Les 12 BAES du devis 1261 ne correspondent plus au quantitatif. Aucune modification.');
 if(autres.length)throw Error('Des BAES supplémentaires non identifiés figurent sur la fiche. Aucune modification.');
 if(verification.length&&
    (verification.length!==7||!unique(verification)||INSERM_R1_SUPPLEMENT.some(n=>!verification.some(b=>numeroBaes(b)===n))))
  throw Error('Inventaire des sept vérifications complémentaires incomplet. Aucune modification.');
 return {travaux,verification};
}

export function attestationVerificationR1(original,verification,authorName=''){
 if(!Array.isArray(verification)||verification.length!==7)
  throw Error('Sept fiches BAES sont nécessaires pour le rapport complémentaire.');
 const now=new Date().toISOString();
 const state=original.state||{};
 return {
  moduleKey:'baes',
  ref:INSERM_R1_VERIF_REF,
  authorName,
  createdAt:now,
  updatedAt:now,
  context:{
   client:'INSERM',adresse:state.adresse||'8 rue des Fossés Saint-Marcel, 75005 Paris',
   siteName:'Institut du Fer à Moulin – Vérification complémentaire RDC et R-1',
   devis:'001240',
   sourceRef:original.ref,
   headers:{reference:INSERM_R1_VERIF_REF,client:'INSERM',
     adresse:state.adresse||'8 rue des Fossés Saint-Marcel, 75005 Paris',
     site:'Institut du Fer à Moulin',ordre:'Complément de vérification BAES – dossier n° 1240'}
  },
  state:{
   dateControle:'', // Ne pas inventer la date d'essai : à compléter par le technicien.
   reference:INSERM_R1_VERIF_REF,
   technicien:'',client:'INSERM',
   adresse:state.adresse||'8 rue des Fossés Saint-Marcel, 75005 Paris',
   operation:'Vérification complémentaire BAES – salle de conférence RDC (n° 70) et R-1 (n° 71 à 76)',
   intervention:'Maintenance / vérification',interventionAutre:'',
   tests:[],dureeEssai:'',
   observationsGenerales:'Contrôle complémentaire enregistré à la suite de l’intervention du devis 1261. Les blocs n° 70, 72 et 73 sont signalés non conformes. Les blocs n° 71, 74, 75 et 76 sont signalés conformes. Vérifier la date, les essais et l’identification du contrôleur avant validation.',
   conclusionGenerale:'Trois anomalies à traiter : BAES n° 70 (RDC), n° 72 et n° 73 (R-1). Aucune remise en conformité de ces trois blocs n’est déclarée dans ce document.',
   signature:'',
   telecommandes:[],
   // Les essais saisis et les photos du terrain restent inchangés.
   baes:verification.map(b=>structuredClone(b))
  }
 };
}
export function attestationTravauxR1Corrigee(original,travaux){
 const next=structuredClone(original);
 next.state.baes=travaux.map(b=>structuredClone(b));
 const initial=String(next.state.observationsGenerales||'').trim();
 const note='Les BAES n° 70 à 76 ont été classés dans une attestation distincte de vérification complémentaire (dossier 1240). Ils ne font pas partie des remplacements prévus au devis 1261.';
 if(!initial.includes('BAES n° 70 à 76'))next.state.observationsGenerales=(initial?initial+'\n\n':'')+note;
 next.updatedAt=new Date().toISOString();
 return next;
}
