// Mediabat imprime deux blocs distincts au-dessus du tableau. Les coordonnées
// d'un bloc ne doivent jamais servir de valeurs de repli pour l'autre.
const compact = text => text.replace(/\s+/gu, ' ').trim();
const join = items => compact(items.map(i => i.text).join(' '));
const key = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim();

export function sheetRows(items) {
  const rows = [];
  for (const item of items.filter(i => i.text.trim()).sort((a, b) => b.y - a.y)) {
    let row = rows.at(-1);
    if (!row || row.y - item.y >= 2.5) {
      row = {y: item.y, items: []};
      rows.push(row);
    }
    row.items.push(item);
  }
  for (const row of rows) row.items.sort((a, b) => a.x - b.x);
  return rows;
}

// Certaines polices des anciens exports sans table ToUnicode sont lues en
// MacRoman par PDF.js. D'autres polices du même PDF sont déjà en Unicode.
const misread = /[Nn]\s*∞|[a-z][ÈËÍÙ]|[A-Z][ÈËÍÙ][a-z]|È(?:lect|clair|quip|tat|chang)|[A-Z][¬‘»…][A-Z]|…[A-Z]|[a-zA-Z]‚[a-z]|[dlDL]í|[‡˘]|\sñ\s/;
function normalizePages(pages) {
  const fonts = new Set();
  for (const page of pages) {
    for (const i of page.items) if (i.fontName && misread.test(i.text)) fonts.add(i.fontName);
  }
  let mapping;
  function normalize({text, fontName}) {
    if (misread.test(text) || (fonts.has(fontName) && !/[éèàçÉô’]|[A-Z]È[A-Z]/.test(text))) {
      if (!mapping) {
        const bytes = Uint8Array.from({length: 256}, (_, n) => n);
        const win = new TextDecoder('windows-1252').decode(bytes);
        const mac = new TextDecoder('macintosh').decode(bytes);
        mapping = new Map([...mac].map((c, i) => [c, win[i]]));
      }
      text = text.replace(/[^\x00-\x7f]/gu, c => mapping.get(c) ?? c);
    }
    return compact(text.normalize('NFC'));
  }
  return pages.map(p => sheetRows(p.items.map(i => ({...i, text: normalize(i)}))));
}

const heading = /Feuille de chantier du devis\s+N\s*[°ºo.]?\s*:?\s*(\d+)\s+le\s+(\d{2}\/\d{2}\/\d{4})/i;
const prices = /€|\d\s*(?:EUR(?:OS?)?|Ä)\b|\b(?:total|montant|prix)\s+(?:H\.?T|T\.?T\.?C|unitaire)|\bP\.?\s*U\.?\s*(?:H\.?T|T\.?T\.?C)/i;
const siteLabel = /^(?:adresse (?:du |des? |d['’])?(?:chantier|travaux|intervention)|lieu (?:du chantier|d['’]intervention))\s*:?\s*/i;
const customerLabel = /^(?:client|destinataire|factur[ée] à|adresse (?:du client|de facturation))(?:\s*:\s*|$)/i;
const refLabel = /^(?:(?:votre |nos? )?r[ée]f(?:[ée]rence)?\b\.?|(?:bon de |n[°ºo.]\s*(?:de )?)?commande\b|b\.?c\b\.?)\s*(?:client\s*)?(?:[:#-]\s*)?(?:n\s*[°ºo.]\s*:?\s*)?(.*)$/i;
const ownCompany = /\bopus(?:[.\s-]*[eé]lec)?\b/i;
const qtyHeader = i => /^(?:qt[ée]|quantit[ée])\.?$/i.test(i.text);

function headerBlocks(rows, width) {
  const left = [], right = [], caption = [];
  let previousY;
  for (const row of rows) {
    const site = join(row.items.filter(i => i.x < width / 2));
    const customer = join(row.items.filter(i => i.x >= width / 2));
    // Le sous-titre centré et ses retours à la ligne sont séparés des deux
    // colonnes par une ligne blanche. Il peut aussi s'agir d'une commande.
    const centered = row.items[0].x > width / 4 || site.length > 55;
    if (!customer && left.length && (caption.length || (centered && row.y < previousY - 23))
        && !ownCompany.test(site) && !contactLabel.test(site) && !site.match(coordLabel)) {
      caption.push(site);
    } else {
      if (site) left.push(site);
      if (customer) right.push(customer);
    }
    previousY = row.y;
  }
  let start = left.findIndex(line => siteLabel.test(line));
  const clientStart = right.findIndex(line => customerLabel.test(line));
  // Si le titre du cadre manque, exiger les deux colonnes dans leur ordre
  // habituel, une voie et une commune. Ne jamais copier le bloc de droite.
  if (start < 0 && right.length && !right.some(line => siteLabel.test(line) || ownCompany.test(line))
    && !left.some(line => customerLabel.test(line) || ownCompany.test(line))
    && left.some(line => street.test(line)) && left.some(line => postal.test(line))) start = 0;
  return {
    site: start < 0 ? [] : left.slice(start).map(line => line.replace(siteLabel, '')).filter(Boolean),
    customer: right.slice(Math.max(0, clientStart)).map(line => line.replace(customerLabel, '')).filter(Boolean),
    caption: caption.join(' '),
  };
}

const phone = /(?:^|[^\d])((?:0|(?:\+|00)33[ .-]*(?:\(0\)[ .-]*)?)[1-9](?:[ .\/-]*\d){8})(?!\d)/;
const email = /[\w.+%-]+@[\w.-]+\.[a-z]{2,}/i;
const contactLabel = /^(?:contact|interlocuteur|correspondant|personne à contacter|[àa] l['’]attention de|gardien(?:ne)?)(?: (?:sur (?:place|site)|(?:du )?chantier|client))?\s*(?::|-|$|\s)\s*/i;
const coordLabel = /(?:^|\s)(?:t[ée]l(?:[ée]phone)?\.?|mobile|portable|port\.|gsm|e-?mail|courriel|mail)(?: (?:fixe|portable|client|chantier))?\s*(?::\s*|(?=\+|\d|\S+@|$))/gi;
const taxLabel = /^(?:n\s*[°ºo.]?\s*)?(?:de\s+)?(?:siret|siren|tva|rcs)\b/i;
const street = /^(?:\d{1,4}(?:\s*(?:[-/]|à|et)\s*\d{1,4})?\s*(?:bis|ter|quater|[a-c]\b)?\s*,?\s*)?(?:rue|r\.|av(?:enue|\.)?|boulevard|bd|bld|all[ée]e|all\.|chemin|ch\.|route|rte|impasse|imp\.|place|pl\.|square|quai|cours|passage|voie|sentier|faubourg|promenade|rond[- ]point|parvis|esplanade|mont[ée]e|lieu[- ]dit|venelle)(?=\s|$)/i;
const postal = /(?:^|[\s,–-])(?:F-)?(\d{2}\s?\d{3})(?=\s+[\p{L}]|$)/u;
const sitePrefix = /^(?:h[ôo]pital|r[ée]sidence|b[âa]t(?:iment|\.)?|institut|[ée]cole|coll[èe]ge|lyc[ée]e|centre|clinique|immeuble|parc|campus|mairie|agence|jardin|gymnase|cr[èe]che|salle|site|(?:groupe|ensemble) scolaire|[ée]tablissement|local technique)(?:[\s.:-]|$)/i;
const trimSeparator = text => text.replace(/^[\s,:|/–—-]+|[\s,:|/–—-]+$/g, '');

function extraSiteContacts(rows) {
  const contacts = [];
  let onsite = false;
  for (const row of rows) {
    if (row.items.some(qtyHeader)) break;
    const line = join(row.items);
    if (ownCompany.test(line)) break;
    // Sous le titre figurent aussi le chargé d'affaire et la date de visite.
    // Seules des lignes explicitement rattachées au chantier sont recevables.
    onsite = /^contact (?:sur (?:place|site)|(?:du )?chantier)\b/i.test(line)
      || (onsite && !!line.match(coordLabel));
    if (onsite) contacts.push(line);
  }
  return contacts;
}

function parseBlock(lines) {
  const info = {contact: '', phone: '', email: '', siret: '', vat: '', reference: '',
    address: '', names: [], sites: [], notes: [], explicitSubject: false};
  const locations = [];
  let road = '', city = '', pendingContact = false;
  const endLocation = () => {
    const text = [road, city].filter(Boolean).join('\n');
    if (text && !locations.includes(text)) locations.push(text);
    road = city = '';
  };
  for (let line of lines) {
    if (ownCompany.test(line)) break;
    const ref = line.match(refLabel);
    if (ref) { info.reference ||= ref[1]; continue; }
    if (taxLabel.test(line)) {
      info.siret ||= line.match(/siret\s*:?\s*((?:\d[ .-]*){13}\d)(?!\d)/i)?.[1].replace(/\D/g, '') || '';
      info.vat ||= line.match(/tva(?:\s+intra(?:com(?:munautaire)?)?\.?)?\s*:?\s*([A-Z]{2}[\dA-Z ]{6,})$/i)?.[1].replace(/\s/g, '') || '';
      continue;
    }
    if (/^(?:fax|t[ée]l[ée]copie|www\.|https?:|date de visite|affaire suivie par)\b/i.test(line)) continue;
    const tel = line.match(phone)?.[1], mail = line.match(email)?.[0];
    const labeled = contactLabel.test(line);
    if (labeled || tel || mail || line.match(coordLabel)) {
      info.phone ||= tel || '';
      info.email ||= mail || '';
      const name = trimSeparator(line.replace(contactLabel, '').replace(coordLabel, ' ')
        .replace(new RegExp(phone, 'g'), ' ').replace(new RegExp(email, 'g'), ' '));
      if (labeled || pendingContact || /^(?:M\.|Mme\b|Monsieur\b|Madame\b)/i.test(name)) info.contact ||= name;
      pendingContact = labeled && !name && !tel && !mail;
      continue;
    }
    if (/^[*•]/.test(line)) { info.notes.push(line); continue; }
    if (/^(?:objet|intitul[ée]|nature des travaux|chantier)\s*:/i.test(line)) {
      info.explicitSubject = true;
      line = line.replace(/^[^:]+:/, '').trim();
      if (!line) continue;
    }
    if (/^(?:site|[ée]tablissement|nom du site|lieu)\s*:/i.test(line)) {
      info.sites.push(line.replace(/^[^:]+:/, '').trim());
      continue;
    }
    line = line.replace(/^adresse(?: de facturation)?\s*:\s*/i, '');
    if (road && street.test(line)) endLocation();
    const zip = line.match(postal);
    if (zip) {
      if (city && !city.startsWith(zip[1].replace(' ', ''))) endLocation();
      city ||= zip[1].replace(' ', '') + line.slice(zip.index + zip[0].length);
      line = trimSeparator(line.slice(0, zip.index));
      if (!line) continue;
    }
    if (street.test(line)) {
      const number = /^\d{1,4}(?:\s*(?:bis|ter))?$/i.test(info.names.at(-1)) ? info.names.pop() + ' ' : '';
      road ||= number + line;
    }
    else if (pendingContact) info.contact ||= line;
    else if (/^(?:entrée|accès|étage|porte|escalier|digicode|code d['’]accès)\b/i.test(line)) info.notes.push(line);
    else if (/^\d{5}$/.test(city) && /^\p{L}/u.test(line)) city += ' ' + line;
    else if (road && !city && !sitePrefix.test(line)) road += ' ' + line;
    else if (info.sites.length && !city && !/^\d{1,4}$/.test(line)) info.sites.push(line);
    else if (!city || sitePrefix.test(line)) info.names.push(line);
    pendingContact = false;
  }
  endLocation();
  if (locations.length > 1) {
    // Garder les adresses distinctes, sans rattacher les travaux au premier site.
    info.notes.push(...locations);
    info.multiple = true;
  } else info.address = locations[0] || '';
  return info;
}

function clientFields(info) {
  const [first = '', ...names] = info.names;
  let client = first;
  // La raison sociale en capitales peut se poursuivre sur une seconde ligne.
  while (names.length && client === client.toUpperCase() && names[0] === names[0].toUpperCase()
    && !sitePrefix.test(names[0]) && !/^(?:d[ée]l[ée]gation|service|direction|d[ée]partement|BP|CS)\b/i.test(names[0])) {
    client += ' ' + names.shift();
  }
  return {
    client, clientDetail: [...names, ...info.sites].join('\n'), billingAddress: info.address,
    clientPhone: info.phone, clientEmail: info.email, clientContact: info.contact,
    siret: info.siret, vat: info.vat,
  };
}

function matchingEstablishment(info, {client, billingAddress}) {
  if (info.notes.length || !/^(?:ensemble scolaire|ecole|hopital|college|lycee|clinique)\b/.test(key(client))) return '';
  const [road, city] = info.address.split('\n');
  const [billingRoad, billingCity] = billingAddress.split('\n');
  if (!city || !billingCity || key(road) !== key(billingRoad)) return '';
  return city.slice(0, 5) === billingCity.slice(0, 5) ? client : '';
}

const generic = /^(?:(?:frais (?:de |d ))?(?:deplacements?|transport|installation de chantier)|main d oeuvre|autre article|fournitures?|materiel|electricite|travaux(?: electriques| divers)?|divers|prestations?|parties communes|ex loge|avenant \d+.*|lot \d+)$/;
function siteFields(info, caption, entries, client) {
  const titles = [], sites = [];
  for (const line of info.names) {
    if (sites.length) {
      sites.push(line);
      continue;
    }
    const parts = line.split(/\s+[–—-]\s+/);
    const start = parts.findIndex(part => sitePrefix.test(part));
    if (start >= 0) sites.push(parts.splice(start).join(' – '));
    if (parts.length) titles.push(parts.join(' – '));
  }
  let siteName = [...new Set([...sites, ...info.sites])].join(' ').replace(/\s+[-—]\s+/g, ' – ')
    || matchingEstablishment(info, client);
  if (info.multiple && siteName) {
    info.notes.unshift(siteName);
    siteName = '';
  }
  const subject = titles.join(' ');
  const useful = text => text && !generic.test(key(text)) && !postal.test(text)
    && !sitePrefix.test(text) && !street.test(text) && key(text) !== key(siteName);
  const roots = entries.filter(e => !e.code.includes('.') && useful(e.title));
  const chantier = caption || (info.explicitSubject && useful(subject) ? subject : '') || (roots.length === 1 ? roots[0].title : '')
    || (useful(subject) ? subject : '') || entries.find(e => useful(e.title))?.title || '';
  const short = useful(subject) ? subject : chantier;
  const name = !short || key(siteName).includes(key(short)) ? siteName :
    !siteName || key(short).includes(key(siteName)) ? short : short + ' – ' + siteName;
  return {siteName, siteNotes: info.notes.join('\n'), adresse: info.address, chantier, name,
    contact: info.contact, telephone: info.phone, email: info.email};
}

function parseTasks(pages) {
  const entries = [], parents = new Set();
  let current;
  for (const rows of pages) {
    const columns = rows.find(row => row.items.some(qtyHeader));
    if (!columns) throw Error('Colonnes Libellé / Qte non reconnues.');
    const q = columns.items.find(qtyHeader).x;
    const unit = columns.items.find(i => /^(?:u|unit[ée])\.?$/i.test(i.text))?.x ?? q + 45;
    const boundary = (q + unit) / 2;
    for (const row of rows) {
      if (row.y >= columns.y - 4 || row.y <= 48) continue;
      const label = join(row.items.filter(i => i.x < q - 5));
      const title = label.match(/^(\d+(?:\.\d+)*)\s*[-–—]\s*(.+)$/);
      if (title) {
        const code = title[1];
        for (let dot = code.indexOf('.'); dot >= 0; dot = code.indexOf('.', dot + 1)) parents.add(code.slice(0, dot));
        current = {code, title: title[2], lines: [], quantity: '', unit: ''};
        entries.push(current);
      } else if (current && label) current.lines.push(label);
      // Les sous-lignes « • Main d'œuvre » et « • Autre article » ont leurs
      // propres quantités. Elles ne remplacent jamais celle du poste.
      if (!current || current.quantity || /^[•●]/.test(label)) continue;
      const qty = join(row.items.filter(i => i.x >= q - 5 && i.x < boundary));
      if (/^\d+(?:[,.]\d+)?$/.test(qty)) {
        current.quantity = qty;
        current.unit = join(row.items.filter(i => i.x >= boundary));
      }
    }
  }
  const tasks = entries.filter(e => !parents.has(e.code)).map(({lines, ...entry}) => ({
    ...entry, description: lines.join('\n'),
  }));
  if (!tasks.length) throw Error('Aucun poste de travaux reconnu.');
  const summary = entries.filter(e => parents.has(e.code) && e.lines.length)
    .map(e => [e.title, ...e.lines].join('\n')).join('\n\n');
  return {tasks, summary, entries};
}

export function parseSheet(pages) {
  if (!pages.length) throw Error('PDF vide.');
  if (pages.length > 100) throw Error('PDF limité à 100 pages.');
  const rows = normalizePages(pages);
  const first = rows[0], header = first.findIndex(r => /Feuille de chantier/i.test(join(r.items)));
  const match = header < 0 ? null : first.slice(header, header + 2).map(r => join(r.items)).join(' ').match(heading);
  if (!match) throw Error('Format de feuille de chantier non reconnu. Utilisez le PDF texte exporté de votre logiciel, pas une photo.');
  const [, devis, sheetDate] = match;
  for (const page of rows) {
    for (const row of page) {
      const line = join(row.items);
      if (prices.test(line)) throw Error('Ce document semble contenir des prix. Utilisez la feuille de chantier sans prix.');
      const number = line.match(heading)?.[1];
      if (number && number !== devis) throw Error('Plusieurs numéros de devis dans une même feuille.');
    }
  }
  const blocks = headerBlocks(first.slice(0, header), pages[0].width);
  const site = parseBlock([...blocks.site, ...extraSiteContacts(first.slice(header + 1))]);
  const customer = parseBlock(blocks.customer);
  const ref = blocks.caption.match(refLabel);
  const reference = ref?.[1] || site.reference || customer.reference;
  const responsable = first.map(r => join(r.items)).find(s => /^Affaire suivie par/i.test(s))
    ?.replace(/^Affaire suivie par\s*:?\s*/i, '') || '';
  const {tasks, summary, entries} = parseTasks(rows);
  const client = clientFields(customer);
  return {devis, sheetDate, ...client, reference,
    ...siteFields(site, ref ? '' : blocks.caption, entries, client), responsable, tasks, summary};
}

export async function readSheet(blob) {
  if (blob.size > 25 * 1024 * 1024) throw Error('PDF limité à 25 Mo.');
  const pdf = await import('../vendor/pdf.mjs');
  pdf.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.mjs', import.meta.url).href;
  const loading = pdf.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, useSystemFonts: true,
  });
  try {
    const doc = await loading.promise;
    if (doc.numPages > 100) throw Error('PDF limité à 100 pages.');
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const items = content.items.filter(i => i.str).map(i => ({
        text: i.str, x: i.transform[4], y: i.transform[5], fontName: i.fontName,
      }));
      pages.push({width: page.view[2], items});
      page.cleanup();
    }
    return parseSheet(pages);
  } finally {
    await loading.destroy();
  }
}
