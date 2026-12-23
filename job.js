// AGM Crew App - reads a job's Block 1 lines (as the scheduling runs write them) and sorts them for the crew:
// job type + scope, one main contact (others folded), access, call-ahead, materials; office-only lines hidden.
// Anything it cannot place is still shown under "All job details", so nothing is ever lost from view.
'use strict';

const PHONE_RE = /(\+?1[\s.-]?)?\(?\b(\d{3})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})\b/g;
const TYPE_RE = /^(install(?:ation)?|re-?measure|measure|service call|assess(?:ment)?|repair|delivery|pick-?up|estimate|re-?install|remove|removal|return visit|follow[- ]up|warranty|inspection|replace(?:ment)?)\b\s*(\([^)]*\))?\s*[-:–]\s*/i;
const HIDE_RE = /^(date received|customer requested|on site:|cust\. ?#|ticket|quote \d|status:)/i;
const ACCESS_RE = /^(access|gate|key ?box|lock ?box|code|parking|entry)\b/i;
const EST_RE = /^est(\.|imated\b)/i;
const MAT_RE = /^(materials?\b|trulite|basco|fhc|cgp|obe|sea\b|strybuc|crl|c\.r\. laurence|easton|vitro|cardinal|guardian)|\b(PO \S+.*\bSO|SO\d{5,}|ship date|req\. date|stock order|backordered|b\/o)\b/i;
const CONTACT_START_RE = /^(homeowner|site|contacts?|owner|tenant|manager|super(intendent)?|builder|on site)\s*:/i;
const INVOICE_RE = /invoic|billing|accounts? payable|\bA\/?P\b|\bPO and\b|purchase order|statements?\b|\bstore \d|\baccount \d|remit/i;
const CALL_AHEAD_RE = /\bcall(ed)?[- ]?ahead\b|\bcall (them |her |him |us |the customer )?(before|first)\b|\bheads?[- ]up\b|\b(\d+|an?|one|two|three)\s*[- ]?(min(ute)?s?|hours?|hrs?)\s*(notice|ahead|before|heads|call|prior|warning)\b/i;
// v4.1 labeled Block 1 lines (CA1, Colby 12/5). Written in capitals by the runs, so matched case-sensitively:
// an older event's "Site: his nephew MJ" stays a contact, while "SITE: Camelot By The Sea, Unit 714" is a site line.
const LABEL_RE = /^(SITE|CONTACT|ALSO|ACCESS|CALL AHEAD|MATERIALS|OFFICE):\s*/;

// KEY PICKUP: [place], [address] - [who], [phone] - [hours] - return key   (v2.7, Colby 12/23): the key is somewhere
// other than the job. The dash-separated parts after the address can come in any order or be left out.
const KEY_RE = /^KEY PICK[- ]?UP:\s*/i;
/** The job's key pickup -> {place, map, notes, back, raw} or null. map is '' when the line has no street address. */
function keyOf(lines) {
  const raw = (lines || []).map(l => String(l).trim()).find(l => KEY_RE.test(l));
  if (!raw) return null;
  const parts = raw.replace(KEY_RE, '').replace(/\s*\((per|from|ticket)\b[^)]*\)\s*$/i, '').split(/\s+[-–—]\s+/).map(s => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  const isBack = p => /^return (the )?key\b/i.test(p);
  const place = isBack(parts[0]) ? '' : parts[0];
  let map = '';
  if (place && !/address needed/i.test(raw)) {
    const bits = place.split(/,\s*/), street = b => /^\d+(-?[A-Za-z])?\s+\S/.test(b);   // "100 Example Dr", "700-F Example St"
    const at = bits.map(street).lastIndexOf(true);
    if (at >= 0) map = bits.slice(at).join(', ');
    else if (/\s\d+(-?[A-Za-z])?\s+[A-Za-z]/.test(place.replace(PHONE_RE, ' '))) map = place;
    map = map.replace(/(\b[SN]C(\s+\d{5})?)\b.*$/, '$1');   // nothing after the state and ZIP goes to the map
  }
  return { place, map, notes: parts.slice(place ? 1 : 0).filter(p => !isBack(p) && !/^address needed$/i.test(p)), back: parts.some(isBack), raw };
}

function phonesIn(text) {
  const out = [];
  String(text).replace(PHONE_RE, (m, c, a, b, d, off, whole) => {
    const before = whole.slice(Math.max(0, off - 12), off).toLowerCase();
    const label = (/(cell|mobile|home|work|bus\.?|office|fax|main)\W*$/.exec(before) || [])[1] || '';
    if (label !== 'fax') out.push({ show: a + '-' + b + '-' + d, digits: a + b + d, label: label.replace('.', '') });
    return m;
  });
  return out;
}

/** "(homeowner)" / "(site contact)" in a labeled CONTACT: or ALSO: line -> the role word(s). */
function roleOf(text) {
  const m = /\(([^)]{2,40})\)/.exec(String(text || ''));
  return m && !/\d{3}/.test(m[1]) ? m[1].trim() : '';
}

/** One contact line -> [{name, org, phones, note, office, invoice, main}] */
function contactSegments(line) {
  let text = String(line).trim(), org = '', label = '';
  const lead = CONTACT_START_RE.exec(text);
  if (lead) { label = lead[1].toLowerCase(); text = text.slice(lead[0].length).trim(); }
  // "Company - Person, phone ..." : the part before the first " - " with no phone in it is the company or customer
  const dash = text.indexOf(' - ');
  if (!label && dash > 0 && !phonesIn(text.slice(0, dash)).length && dash < 70) { org = text.slice(0, dash).trim(); text = text.slice(dash + 3); }
  const parts = text.split(/\.\s+(?=[A-Z])|;\s+|\s+·\s+|\bAlso on the ticket:\s*/).map(s => s.trim()).filter(Boolean);
  return parts.map(p => {
    const phones = phonesIn(p);
    const isMain = /\(contact for (this job|scheduling)\)|^contact\b/i.test(p);
    const office = /^(bus\.?|office|main)\b/i.test(p);
    let name = p.replace(/^contact\s+/i, '').replace(/\([^)]*\)/g, ' ').split(/,|\s(?:cell|home|work|mobile)\b|(?=\+?1?[\s.-]?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4})/i)[0]
      .replace(/\s+-\s+.*$/, '').replace(/[.:\s]+$/, '').trim();
    if (office) name = 'Office';
    if (!/[a-z]{2}/i.test(name)) name = 'Other number';
    let note = '';
    if (!phones.length) { note = p.replace(/^[^-]*-\s*/, '').trim(); if (note === p) note = ''; }
    if (label === 'homeowner' || label === 'owner') note = note || 'homeowner';
    if (label === 'site' || label === 'on site') note = note || 'on site';
    return { name: name || label || 'Contact', org, phones, note, office, invoice: INVOICE_RE.test(p), main: isMain, label, raw: p };
  });
}

/** lines: Block 1 lines; extra: {callAhead:[lines]} from Google's side */
function parseJob(lines, extra) {
  const job = { type: '', scope: '', details: [], est: '', materials: [], access: [], callAhead: [], main: null, others: [], hidden: [], crewNotes: [], key: keyOf(lines), raw: lines || [] };
  if (!lines || !lines.length) return job;
  const m = TYPE_RE.exec(lines[0]);
  if (m) {
    job.type = m[1].replace(/^installation$/i, 'install').toUpperCase().replace('-', ' ');
    const s = lines[0].slice(m[0].length).trim();
    job.scope = s.charAt(0).toUpperCase() + s.slice(1);
  } else {
    job.scope = lines[0];
  }
  let contacts = [], seenContact = false;
  for (let i = 1; i < lines.length; i++) {
    const L = lines[i].trim();
    if (!L) continue;
    // CREW NOTE 12/7/26 (RH): ... - the crew's own notes, carried with the ticket (v2.0)
    const cn = /^CREW NOTE\b\s*/.exec(L);
    if (cn) { job.crewNotes.push(L.slice(cn[0].length)); continue; }
    if (job.key && L === job.key.raw) continue;   // has its own box, and the number on it is not a customer contact
    const lab = LABEL_RE.exec(L);
    if (lab) {
      const body = L.slice(lab[0].length).trim();
      switch (lab[1]) {
        case 'OFFICE': job.hidden.push(L); break;                       // office-only (CA2) - never shown to the crew
        case 'SITE': job.details.push(body); break;
        case 'ACCESS': job.access.push(body); break;
        case 'CALL AHEAD': job.callAhead.push(body); break;
        case 'MATERIALS': job.materials.push('Materials: ' + body); break;
        case 'CONTACT': {                                                // the one person the crew calls
          const segs = phonesIn(body).length
            ? contactSegments(body).map(c => Object.assign(c, { note: c.note || roleOf(c.raw) }))
            : [{ name: body.replace(/\s*\([^)]*\)/g, '').trim() || 'Contact', org: '', phones: [], note: roleOf(body), office: false, invoice: false, main: true, label: '', raw: body }];
          if (segs.length) { segs[0].main = true; segs[0].tagged = true; }
          contacts = contacts.concat(segs); seenContact = true; break;
        }
        case 'ALSO':                                                     // other people the crew may need, phones only
          contacts = contacts.concat(contactSegments(body).map(c => Object.assign(c, { label: roleOf(c.raw) || c.label }))); seenContact = true; break;
      }
      continue;
    }
    if (HIDE_RE.test(L)) { job.hidden.push(L); continue; }
    if (ACCESS_RE.test(L)) { job.access.push(L.replace(/^access\s*:\s*/i, '')); continue; }
    if (EST_RE.test(L)) { job.est = L.replace(/\s*\(ticket line[^)]*\)/i, '').replace(/\.$/, ''); continue; }
    if (MAT_RE.test(L) && !CONTACT_START_RE.test(L)) { job.materials.push(L); continue; }
    if (CONTACT_START_RE.test(L) || phonesIn(L).length) { contacts = contacts.concat(contactSegments(L)); seenContact = true; continue; }
    if (CALL_AHEAD_RE.test(L)) { job.callAhead.push(L); continue; }
    if (!seenContact) job.details.push(L); else job.details.push(L);
  }
  (extra && extra.callAhead || []).forEach(c => { if (!KEY_RE.test(c) && !job.callAhead.includes(c)) job.callAhead.push(c); });
  job.callAhead = job.callAhead.filter(c => !/^\D*\b30\s*min/i.test(c) || /\b(hour|hr|45|60|90)\b/i.test(c));

  // invoicing contacts go, unless that would leave no one to call (Colby 12/5)
  const keep = contacts.filter(c => !c.invoice || c.tagged);   // a CONTACT: line is the one to call, whoever it is
  const pool = keep.some(c => c.phones.length) ? keep : contacts;
  // a piece with no number stays only if it names who is on site or the homeowner ("Site: his nephew MJ")
  const people = pool.filter(c => c.tagged || c.phones.length || (c.label && c.name && c.name !== c.label));
  job.main = people.find(c => c.tagged) || people.find(c => c.main && c.phones.length) || people.find(c => c.phones.length && !c.office && c.label !== 'homeowner')
          || people.find(c => c.phones.length) || people[0] || null;
  if (job.main && !job.main.org && !job.main.label) job.main.org = (contacts.find(c => c.org && !c.label) || {}).org || '';
  const mainDigits = new Set(job.main ? job.main.phones.map(p => p.digits) : []);
  const rank = c => (c.office ? 2 : c.label ? 1 : 0);
  job.others = people.filter(c => c !== job.main).map(c => Object.assign(c, {
    same: c.phones.length > 0 && c.phones.every(p => mainDigits.has(p.digits))
  })).sort((a, b) => rank(a) - rank(b));
  return job;
}

/** Unit / room / lot for a job, from the address, the job lines or the title (Colby 12/5: make the unit stand out). */
const UNIT_RE = /\b(unit|apt\.?|apartment|suite|ste\.?|room|rm\.?|villa|bldg\.?|building|lot)\s*#?\s*([A-Z]\s\d+\b|[A-Z]?\d[\w-]*|[A-Z][\w]?-?\d[\w-]*)/i;
function unitOf(where, lines, title) {
  const tryText = (t, hashOk) => {
    if (!t) return null;
    let m = UNIT_RE.exec(t);
    if (m) {
      const kind = m[1].replace(/\.$/, '').toUpperCase().replace(/^(APT|APARTMENT)$/, 'UNIT').replace(/^(STE|SUITE)$/, 'SUITE').replace(/^RM$/, 'ROOM').replace(/^BLDG$/, 'BUILDING');
      const before = t.slice(0, m.index).replace(/[,\s#-]+$/, '').trim();
      return { label: kind + ' ' + m[2].toUpperCase(), place: before && !/\d{3,}/.test(before.split(',').pop()) ? before.split(',').pop().trim() : '' };
    }
    m = hashOk ? /([A-Za-z][A-Za-z .'&]{2,40}?)\s*#\s*([A-Z]?\d[\w-]*)/.exec(t) : null;   // "Camelot By The Sea #714" - the address only
    if (m && !/\b(bath|lite|panel|door|window|option|p)\s*$/i.test(m[1])) return { label: 'UNIT ' + m[2].toUpperCase(), place: m[1].trim() };
    return null;
  };
  const fromWhere = tryText(where, true);
  const fromLines = (lines || []).slice(1).map(l => tryText(l, false)).find(Boolean);   // never the scope line ("Bath #4")
  const best = fromWhere || fromLines || tryText(title, false);
  if (best && !best.place) {
    const other = [fromWhere, fromLines].find(x => x && x.place && x.label === best.label);
    if (other) best.place = other.place;
  }
  return best;
}

/** Block 1 lines the crew may see in "All job details": everything but the office-only lines (CA2). */
function crewLines(lines) {
  return (lines || []).filter(l => !/^OFFICE:/.test(String(l).trim()));
}

if (typeof module !== 'undefined') module.exports = { parseJob, phonesIn, unitOf, crewLines, keyOf };
