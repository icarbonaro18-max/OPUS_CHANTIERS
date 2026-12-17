import test from 'node:test';
import assert from 'node:assert/strict';
import {sheetRows, parseSheet, readSheet} from '../lib/sheet-parser.js';

const item = (text, x, y, fontName) => ({text, x, y, fontName});
const header = 'Feuille de chantier du devis N° 000042 le 11/01/2026';
const table = [item('Libellé', 200, 520), item('Qté', 450, 520), item('U', 500, 520)];
const sample = ({left = [], right = [], caption = [], title = header, jobs} = {}) => [{
  width: 600, items: [
    ...left.map((text, i) => item(text, 40, 800 - i * 12)),
    ...right.map((text, i) => item(text, 325, 800 - i * 12)),
    ...caption.map((text, i) => item(text, 195, 615 - i * 12)),
    item(title, 30, 580), item('Affaire suivie par :', 30, 560),
    item('Responsable exemple', 140, 560), item('Date de visite : 01/01/2026', 30, 540),
    ...table, ...(jobs ?? [item('1 - Remplacement des luminaires', 30, 500)]),
  ],
}];

test('répare seulement le texte mal décodé et sépare enseigne, bâtiment, travaux, devis et référence', () => {
  const pages = sample({
    left: ['Adresse du chantier :', 'CONTR‘LE DíACC»S - H‘PITAL', 'FICTIF ñ B¬TIMENT SUD',
      '16 bis, avenue du Test', '75000 Ville-Test'],
    right: ['CLIENT EXEMPLE', 'DÈlÈgation rÈgionale', 'B‚timent du siËge',
      '22 rue des Exemples', '69000 AUTRE VILLE', 'N∞ SIRET : 000 000 000 00000',
      'N∞ TVA Intracom. : FR00 000 000 000'],
    caption: ['RÈfÈrence n∞000000042'],
    title: header.replace('N°', 'N∞'),
    jobs: [
      item('1 -', 35, 505), item('DIAGNOSTIC DU CONTRÔLE D’ACCÈS', 50, 505),
      item('Essais de sécurité.', 45, 490), item('1.1 - Éclairage et accès', 50, 470),
      item('1.1.1 - Réglage des contrôleurs', 60, 458),
      item('• Main-d’œuvre', 70, 430), item('4', 453, 430), item('H', 500, 430),
    ],
  });
  const result = parseSheet(pages);
  assert.equal(result.devis, '000042');
  assert.equal(result.sheetDate, '11/01/2026');
  assert.equal(result.reference, '000000042');
  assert.equal(result.client, 'CLIENT EXEMPLE');
  assert.equal(result.clientDetail, 'Délégation régionale\nBâtiment du siège');
  assert.equal(result.billingAddress, '22 rue des Exemples\n69000 AUTRE VILLE');
  assert.equal(result.siret, '00000000000000');
  assert.equal(result.vat, 'FR00000000000');
  assert.equal(result.adresse, '16 bis, avenue du Test\n75000 Ville-Test');
  assert.equal(result.siteName, 'HÔPITAL FICTIF – BÂTIMENT SUD');
  assert.equal(result.name, 'CONTRÔLE D’ACCÈS – HÔPITAL FICTIF – BÂTIMENT SUD');
  assert.equal(result.chantier, 'DIAGNOSTIC DU CONTRÔLE D’ACCÈS');
  assert.equal(result.responsable, 'Responsable exemple');
  assert.equal(result.summary, 'DIAGNOSTIC DU CONTRÔLE D’ACCÈS\nEssais de sécurité.');
  assert.deepEqual(result.tasks, [{
    code: '1.1.1', title: 'Réglage des contrôleurs', description: '• Main-d’œuvre', quantity: '', unit: '',
  }]);
  assert.equal(result.hours, undefined);
});

test('exploite les polices sur plusieurs pages sans dégrader les caractères déjà corrects', () => {
  const pages = sample({
    jobs: [item('1 - DÈplacement', 30, 500, 'ancien'), item('2 - Vérification d’un câble', 30, 480, 'unicode')],
  });
  pages.push({width: 600, items: [
    ...table, item('Raccorder le c‚ble en faÁade.', 35, 490, 'ancien'),
    item('Câble en façade à l’étage, ÉCOLE – BÂTIMENT B.', 35, 470, 'unicode'),
  ]});
  const result = parseSheet(pages);
  assert.equal(result.tasks[0].title, 'Déplacement');
  assert.equal(result.chantier, 'Vérification d’un câble');
  assert.equal(result.tasks[1].description, 'Raccorder le câble en façade.\nCâble en façade à l’étage, ÉCOLE – BÂTIMENT B.');
});

test('sépare les contacts du client et du site, même sur une ligne ou après un libellé isolé', () => {
  const result = parseSheet(sample({
    left: ['OPUS ELEC', 'Tél. : 01 99 00 00 01', 'Adresse chantier', 'Éclairage extérieur',
      '7/9, boulevard Exemple', 'Résidence des Tests', '75000 VILLE TEST',
      'Contact sur place : Accueil test – Tél : +33 (0)6 39 98 00 01 – Mail : site@example.test'],
    right: ['Client : CLIENT DE TEST', '8 rue Exemple, 69000 Lyon', 'Contact client :',
      'Service technique', 'Portable : 06.39.98.00.02', 'Courriel : client@example.test'],
    caption: ['COMMANDE N° BC-0003'],
  }));
  assert.equal(result.contact, 'Accueil test');
  assert.equal(result.telephone, '+33 (0)6 39 98 00 01');
  assert.equal(result.email, 'site@example.test');
  assert.equal(result.clientContact, 'Service technique');
  assert.equal(result.clientPhone, '06.39.98.00.02');
  assert.equal(result.clientEmail, 'client@example.test');
  assert.equal(result.adresse, '7/9, boulevard Exemple\n75000 VILLE TEST');
  assert.equal(result.billingAddress, '8 rue Exemple\n69000 Lyon');
  assert.equal(result.siteName, 'Résidence des Tests');
  assert.equal(result.name, 'Éclairage extérieur – Résidence des Tests');
  assert.equal(result.reference, 'BC-0003');
});

test('sans bloc chantier ou avec un bloc émetteur, ne récupère pas ses coordonnées', () => {
  const result = parseSheet(sample({
    left: ['OPUS ELEC', '1 rue du Test', '75000 Paris', 'Tél : 01.99.00.00.00'],
    right: ['CLIENT FICTIF', '1, allée des Exemples', '69000 Lyon', 'E-mail : test@example.test'],
  }));
  assert.equal(result.billingAddress, '1, allée des Exemples\n69000 Lyon');
  assert.equal(result.clientEmail, 'test@example.test');
  for (const k of ['contact', 'email', 'telephone', 'adresse', 'clientContact', 'clientPhone',
    'siteName', 'siteNotes', 'reference', 'siret', 'vat']) assert.equal(result[k], '', k);
  const own = parseSheet(sample({right: ['OPUS ELEC', '1 rue du Test', '75000 Paris', 'contact@example.test']}));
  for (const k of ['client', 'clientEmail', 'billingAddress']) assert.equal(own[k], '', k);
});

test('sans libellé chantier, exige deux colonnes cohérentes et une adresse postale à gauche', () => {
  const left = ['Éclairage des accès', '12 rue Exemple', '71000 Ville'];
  const right = ['EXEMPLE SA', '14 rue de Test', '73000 Autre Ville'];
  const result = parseSheet(sample({left, right}));
  assert.equal(result.adresse, '12 rue Exemple\n71000 Ville');
  assert.equal(result.billingAddress, '14 rue de Test\n73000 Autre Ville');
  assert.equal(result.name, 'Éclairage des accès');
  assert.equal(parseSheet(sample({left})).adresse, '');
  assert.equal(parseSheet(sample({left: left.slice(1, 2), right})).adresse, '');
  assert.equal(parseSheet(sample({left: ['Adresse de facturation', ...left], right})).adresse, '');
});

test('propose le nom d’un établissement uniquement si les deux adresses concordent', () => {
  const left = ['Adresse chantier', 'Éclairage intérieur', '4, rue du Test', '75000 Paris'];
  const right = ['ENSEMBLE SCOLAIRE', 'EXEMPLE', '4 RUE DU TEST', '75000 PARIS CEDEX'];
  const result = parseSheet(sample({left, right}));
  assert.equal(result.siteName, 'ENSEMBLE SCOLAIRE EXEMPLE');
  assert.equal(result.name, 'Éclairage intérieur – ENSEMBLE SCOLAIRE EXEMPLE');
  assert.equal(result.adresse, '4, rue du Test\n75000 Paris');
  assert.equal(result.billingAddress, '4 RUE DU TEST\n75000 PARIS CEDEX');
  for (const other of [
    ['École Test', '5 rue du Test', '75000 Paris'],
    ['Lycée Test', '4 rue du Test', '75001 Paris'],
    ['Collège Test', '4 rue du Test'],
    ['Cabinet Test', '4 rue du Test', '75000 Paris'],
  ]) assert.equal(parseSheet(sample({left, right: other})).siteName, '');
  const named = parseSheet(sample({left: [...left, 'Bâtiment principal'], right}));
  assert.equal(named.siteName, 'Bâtiment principal');
  const noAddress = parseSheet(sample({left: left.slice(0, 2), right}));
  assert.equal(noAddress.siteName, '');
  assert.equal(noAddress.adresse, '');
});

test('sous le titre, ne lit que les coordonnées explicitement rattachées au contact chantier', () => {
  for (const label of ['Contact sur place', 'Contact chantier']) {
    const pages = sample({right: ['CLIENT EXEMPLE', 'courriel : client@example.test']});
    pages[0].items.push(
      item('Tél. : 01 99 00 00 01', 35, 572),
      item(label + ' :', 35, 555), item('Accueil du site', 140, 555),
      item('Tél. : 01 99 00 00 02', 35, 548),
      item('Email : site@example.test', 35, 544),
      item('Contact sur place : Ne pas lire', 35, 26),
    );
    const result = parseSheet(pages);
    assert.equal(result.contact, 'Accueil du site');
    assert.equal(result.telephone, '01 99 00 00 02');
    assert.equal(result.email, 'site@example.test');
    assert.equal(result.clientEmail, 'client@example.test');
  }
});

test('réunit les libellés, les numéros de voie, les codes postaux et les communes coupés', () => {
  const result = parseSheet(sample({left: [
    'Adresse des travaux', 'Objet : Réparation des', 'prises de la salle', 'Site : Bâtiment test',
    '12', 'rue Ève', '70 000', 'Ville-Test', 'Téléphone : non renseigné', 'N° de commande : 0001234',
  ]}));
  assert.equal(result.adresse, '12 rue Ève\n70000 Ville-Test');
  assert.equal(result.name, 'Réparation des prises de la salle – Bâtiment test');
  assert.equal(result.siteName, 'Bâtiment test');
  assert.equal(result.telephone, '');
  assert.equal(result.reference, '0001234');
});

test('ne transforme pas une liste de sites en adresse unique et conserve les détails de chaque site', () => {
  const result = parseSheet(sample({
    left: ['Adresse chantier', 'VÉRIFICATION DES BLOCS', 'DE SECOURS (BAES)',
      '*Centre A : 5 BAES', '*Centre B : 8 BAES'],
    right: ['ENSEMBLE DE TEST', 'RÉGIONAL', '11 chemin du Siège', '75000 Ville'],
    jobs: [item('1 - CENTRE A – 70000 VILLE A', 30, 490), item('1.1 - Vérification', 40, 470),
      item('2 - CENTRE B – 80000 VILLE B', 30, 450), item('2.1 - Vérification', 40, 430)],
  }));
  assert.equal(result.client, 'ENSEMBLE DE TEST RÉGIONAL');
  assert.equal(result.adresse, '');
  assert.equal(result.siteName, '');
  assert.equal(result.siteNotes, '*Centre A : 5 BAES\n*Centre B : 8 BAES');
  assert.equal(result.chantier, 'VÉRIFICATION DES BLOCS DE SECOURS (BAES)');
  assert.equal(result.name, result.chantier);
});

test('conserve le sous-titre centré, les vraies quantités et les suites de poste entre deux pages', () => {
  const pages = sample({
    left: ['Adresse chantier', 'RÉFECTION TABLEAU', '4-6 place du Test', '69000 LYON'],
    caption: ['Réfection et repérage', 'des tableaux'],
    jobs: [item('1 - Déplacement', 25, 490), item('2 - Pose de tableaux', 25, 460),
      item('2', 453, 440), item('ENS', 492, 440), item('• Autre article', 25, 412),
      item('1', 453, 412), item('U', 500, 412)],
  });
  pages.push({width: 600, items: [
    ...table, item('• Main d’œuvre', 30, 480), item('8,5', 453, 480), item('H', 500, 480),
    item('Suite des consignes.', 30, 458),
  ]});
  const result = parseSheet(pages);
  assert.equal(result.reference, '');
  assert.equal(result.name, 'RÉFECTION TABLEAU');
  assert.equal(result.chantier, 'Réfection et repérage des tableaux');
  assert.equal(result.adresse, '4-6 place du Test\n69000 LYON');
  assert.equal(result.tasks[1].quantity, '2');
  assert.equal(result.tasks[1].unit, 'ENS');
  assert.match(result.tasks[1].description, /Suite des consignes/);
});

test('regroupe les fragments par position sans changer la source', () => {
  const items = [item('B', 300, 802), item('A', 50, 800), item(' ', 30, 820), item('C', 30, 789)];
  const rows = sheetRows(items);
  assert.deepEqual(rows.map(r => r.items.map(i => i.text)), [['A', 'B'], ['C']]);
  assert.equal(items[0].text, 'B');
});

test('refuse les prix, le mélange de devis, les tableaux absents et les PDF hors limites', async () => {
  for (const price of ['P.U. HT', 'Prix unitaire', 'Total TTC', '1 234,50 €', 'Montant HT', '22 EUR']) {
    assert.throws(() => parseSheet([...sample(), {width: 600, items: [...table, item(price, 30, 400)]}]), /prix/);
  }
  assert.throws(() => parseSheet([...sample(), ...sample({title: header.replace('42', '43')})]), /devis/);
  assert.throws(() => parseSheet([{width: 600, items: [item(header, 35, 700)]}]), /Colonnes/);
  assert.throws(() => parseSheet(sample({jobs: []})), /poste/);
  assert.throws(() => parseSheet([]), /vide/);
  assert.throws(() => parseSheet(Array(101).fill({})), /100 pages/);
  await assert.rejects(readSheet({size: 25 * 1024 * 1024 + 1}), /25 Mo/);
});

test('lit un PDF texte synthétique créé localement avec le moteur embarqué', async () => {
  const {jsPDF} = await import('../vendor/jspdf.js');
  const doc = new jsPDF({unit: 'pt', format: 'a4'});
  doc.setFontSize(9);
  for (const i of sample({left: ['Adresse chantier', 'Éclairage', '3 rue Exemple', '75000 Ville'],
    right: ['Société test']})[0].items) doc.text(i.text, i.x, 842 - i.y);
  const sheet = await readSheet(new Blob([doc.output('arraybuffer')], {type: 'application/pdf'}));
  assert.equal(sheet.client, 'Société test');
  assert.equal(sheet.adresse, '3 rue Exemple\n75000 Ville');
  assert.equal(sheet.chantier, 'Remplacement des luminaires');
});

test('deux adresses distinctes restent dans les précisions, jamais de rue et commune mélangées', () => {
  const result = parseSheet(sample({
    left: ['Adresse du chantier', 'Visites annuelles', 'Site : Clinique A', '2 rue Test', '75000 Ville',
           'Site : Clinique B', '5 boulevard Exemple', '92000 Commune'],
    right: ['GROUPE FICTIF', '7 boulevard Siège', '90000 Commune']
  }));
  assert.equal(result.adresse, '');
  assert.equal(result.siteName, '');
  assert.match(result.siteNotes, /2 rue Test\n75000 Ville/);
  assert.match(result.siteNotes, /5 boulevard Exemple\n92000 Commune/);
  assert.doesNotMatch(result.siteNotes, /boulevard Siège/);
  const one = parseSheet(sample({left:['Adresse du chantier', '2 rue Test', 'Entrée A', '75000 Ville']}));
  assert.equal(one.adresse, '2 rue Test\n75000 Ville');
  assert.equal(one.siteNotes, 'Entrée A');
});
