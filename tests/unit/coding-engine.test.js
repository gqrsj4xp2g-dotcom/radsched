const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const html = fs.readFileSync(path.join(__dirname, "../../index.html"), "utf8");
const scripts = Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi), m => m[1]);
const engine = scripts.find(script => script.includes("window.codingScore = function"));
assert.ok(engine, "the shipped browser scorer is present");

function loadScorer(posture = "professional") {
  const elements = { "coding-posture": { value: posture }, "coding-year": { value: "2025" } };
  const window = {};
  vm.runInNewContext(engine, { window, document: { getElementById: id => elements[id] } });
  window.codingSetConfig();
  return window.codingScore;
}

const score = loadScorer();
function activeCodes(report) {
  return Array.from(score(report).lines).filter(line => !line.blocked_by_ncci).map(line => line.code);
}

test("history and comparison cannot generate current procedures, keywords or add-on units", () => {
  const report = "EXAM: CT abdomen and pelvis without IV contrast.\nHISTORY: Liver biopsy last year.";
  assert.deepEqual(activeCodes(report), ["74176"]);
  assert.equal(score(report).reimbursement.total, 79.25);
  assert.deepEqual(activeCodes("HISTORY: Thyroid biopsy and liver biopsy."), []);
  assert.deepEqual(activeCodes("EXAM: CT chest without IV contrast.\nCOMPARISON: Prior thyroid biopsy."), ["71250"]);
  assert.deepEqual(activeCodes("EXAM: Liver biopsy.\nHISTORY: 22 minutes of moderate sedation last year."), ["47000"]);
});

test("a repeated phrase in the current report cites the performed occurrence", () => {
  const report = "HISTORY: Thyroid biopsy.\nPROCEDURE: Thyroid biopsy.";
  const line = score(report).lines.find(line => line.code === "60100");
  assert.ok(line);
  assert.equal(line.supporting_spans[0].start, report.lastIndexOf("Thyroid biopsy"));
  assert.deepEqual(activeCodes("Liver biopsy last year. Liver biopsy performed today."), ["47000"]);
});

test("the exam side takes precedence over history and incidental findings", () => {
  const history = "\nHISTORY: Prior left knee replacement.";
  function sides(report) {
    return Array.from(score(report).lines[0].modifiers, m => m.code).filter(code => ["LT", "RT", "50"].includes(code));
  }
  assert.deepEqual(sides("EXAM: MRI right knee without IV contrast." + history), ["RT"]);
  assert.deepEqual(sides("EXAM: MRI knee without IV contrast." + history), []);
  assert.deepEqual(sides("EXAM: MRI right knee without IV contrast.\nFINDINGS: Left knee replacement."), ["RT"]);
  assert.deepEqual(sides("EXAM: MRI both knees without IV contrast."), ["50"]);
});

test("brain MRI distinguishes all three contrast protocols", () => {
  assert.deepEqual(activeCodes("EXAM: MRI brain with IV contrast only."), ["70552"]);
  assert.equal(score("EXAM: MRI brain with IV contrast only.").reimbursement.total, 81.19);
  assert.deepEqual(activeCodes("EXAM: MRI brain without IV contrast."), ["70551"]);
  for (const contrast of ["with and without IV contrast", "without and with contrast"]) {
    assert.deepEqual(activeCodes("EXAM: MRI brain " + contrast), ["70553"]);
  }
});

test("a spelled-out CTA produces one acquisition, including with a generic CT technique", () => {
  const exam = "EXAM: CT angiography of the neck with IV contrast.";
  for (const technique of ["CTA neck with MIP on an independent workstation.", "CT images were acquired."]) {
    assert.deepEqual(activeCodes(exam + "\nTECHNIQUE: " + technique), ["70498"]);
  }
  assert.deepEqual(activeCodes("EXAM: CT neck with IV contrast."), ["70491"]);
  assert.deepEqual(activeCodes("EXAM: CT head without contrast and CTA neck with IV contrast."), ["70450", "70498"]);
  assert.deepEqual(activeCodes("EXAM: CT neck with IV contrast; separate CTA neck acquisition with IV contrast."), ["70491", "70498"]);
});

test("2D reformats do not trigger 3D charges and documented volume rendering still does", () => {
  const exam = "EXAM: CT chest with IV contrast.\nTECHNIQUE: ";
  assert.deepEqual(activeCodes(exam + "Only standard axial images and coronal MPR."), ["71260"]);
  assert.deepEqual(activeCodes(exam + "Sagittal MPR on an independent workstation."), ["71260"]);
  assert.deepEqual(activeCodes(exam + "Coronal MPR. No separate 3D rendering was performed."), ["71260"]);
  assert.deepEqual(activeCodes(exam + "3D rendering performed."), ["71260", "76376"]);
  assert.deepEqual(activeCodes(exam + "3D rendering performed on an independent workstation."), ["71260", "76377"]);
});

test("indicator 4 pays the largest professional component in full regardless of exam order", () => {
  for (const exams of ["CT head and CT chest", "CT chest and CT head"]) {
    const estimate = score("EXAM: " + exams + " without IV contrast.").reimbursement;
    assert.equal(estimate.total, 86.05);
    assert.equal(estimate.per.find(p => p.code === "71250").allowance, 49.17);
    assert.equal(estimate.per.find(p => p.code === "70450").allowance, 36.88);
  }
  assert.equal(score("EXAM: CT head without IV contrast.").reimbursement.total, 38.82);
  const vascular = score("EXAM: Ultrasound carotid and lower extremity venous duplex.").reimbursement;
  assert.deepEqual(Array.from(vascular.per, p => p.code), ["93880", "93971"]);
  assert.equal(vascular.total, vascular.naive);
});

test("global imaging fees independently rank the professional and technical components", () => {
  const globalScore = loadScorer("global");
  const estimate = globalScore("EXAM: CT abdomen and pelvis without IV contrast; MRI right knee without IV contrast.").reimbursement;
  const dollars = rvu => Math.round(rvu * 32.3465 * 100) / 100;
  assert.equal(estimate.per.find(p => p.code === "74176").allowance, dollars(2.45 + 3.14 * 0.5));
  assert.equal(estimate.per.find(p => p.code === "73721").allowance, dollars(1.91 * 0.95 + 4.28));
});

test("global vascular studies use the indicator-6 technical allowance", () => {
  const globalScore = loadScorer("global");
  const exam = "EXAM: Ultrasound carotid and lower extremity venous duplex.";
  assert.equal(globalScore(exam).reimbursement.total, 272.68);
  assert.equal(score(exam).reimbursement.total, score(exam).reimbursement.naive);
});

test("score completed acquisitions using their own contrast and side", () => {
  for (const text of [
    "CT head without IV contrast; MRI brain with IV contrast",
    "MRI brain with IV contrast and CT head without IV contrast",
    "CT head without IV contrast.\nEXAM: MRI brain with IV contrast"
  ]) assert.deepEqual(activeCodes("EXAM: " + text).sort(), ["70450", "70552"]);
  const lines = score("EXAM: MRI right shoulder without IV contrast and MRI left knee without IV contrast").lines;
  const side = code => Array.from(lines.find(l => l.code === code).modifiers, m => m.code);
  assert.deepEqual(side("73221"), ["26", "RT"]);
  assert.deepEqual(side("73721"), ["26", "LT"]);
  assert.deepEqual(activeCodes("EXAM: CT abdomen and pelvis with oral contrast only. No IV contrast."), ["74176"]);
  assert.deepEqual(activeCodes("EXAM: CT abdomen and pelvis with oral and IV contrast."), ["74177"]);
});

test("a performed protocol takes precedence over an order or canceled procedure", () => {
  assert.deepEqual(activeCodes("EXAM: Liver biopsy.\nTECHNIQUE: Patient declined before the procedure began. No biopsy or needle placement was performed."), []);
  assert.deepEqual(activeCodes("EXAM: Liver biopsy.\nTECHNIQUE: A core biopsy was obtained."), ["47000"]);
  assert.deepEqual(activeCodes("EXAM: MRI brain with and without IV contrast.\nTECHNIQUE: Noncontrast images only. Patient declined contrast; no postcontrast imaging was obtained."), ["70551"]);
  assert.deepEqual(activeCodes("EXAM: CT abdomen and pelvis without IV contrast.\nTECHNIQUE: Liver biopsy was not performed."), ["74176"]);
});

test("interventional procedure, level, and guidance are explicit", () => {
  for (const [text, code] of [
    ["Fluoroscopic retrieval of an IVC filter. The pre-existing filter was removed intact. No new filter was placed.", "37193"],
    ["IVC filter placement. The new filter was deployed in the infrarenal IVC.", "37191"],
    ["Fluoroscopic exchange of existing right nephrostomy catheter through the existing tract.", "50435"],
    ["New percutaneous right nephrostomy catheter placement.", "50432"],
    ["Therapeutic paracentesis performed by landmarks without imaging guidance.", "49082"],
    ["Ultrasound-guided therapeutic paracentesis.", "49083"],
    ["Thoracentesis performed by landmarks without imaging guidance.", "32554"],
    ["Ultrasound-guided thoracentesis.", "32555"],
    ["Percutaneous vertebroplasty at L2 without balloon or cavity creation.", "22511"],
    ["Balloon kyphoplasty at L2.", "22514"],
    ["Balloon kyphoplasty at T8.", "22513"],
    ["Percutaneous vertebroplasty at T8.", "22510"]
  ]) assert.deepEqual(activeCodes("PROCEDURE: " + text), [code], text);
  for (const text of ["IVC filter.", "Nephrostomy catheter.", "Thoracentesis.", "Paracentesis.", "Vertebral augmentation."]) {
    assert.deepEqual(activeCodes("PROCEDURE: " + text), [], text);
    assert.ok(score("PROCEDURE: " + text).review_reasons.length, text);
  }
});

test("separate exam headings retain their own performed protocol and uncertainty",()=>{
  const text="EXAM: MRI brain with and without IV contrast.\nTECHNIQUE: Noncontrast images only. Patient declined contrast.\nEXAM: CT chest with IV contrast.";
  assert.deepEqual(activeCodes(text).sort(),["70551","71260"]);
  assert.deepEqual(activeCodes("EXAM: Liver biopsy.\nTECHNIQUE: Liver biopsy was not performed."),[]);
  assert.ok(score("EXAM: Liver biopsy.\nTECHNIQUE: Procedure was aborted after needle placement.").review_reasons.length);
  assert.deepEqual(activeCodes("EXAM: CT head without IV contrast and MRI knee without IV contrast.\nTECHNIQUE: A separate liver biopsy was performed.").sort(),["47000","70450","73721"]);
});

test("guidance and access steps do not become separate diagnostic or filter services",()=>{
  assert.deepEqual(activeCodes("PROCEDURE: Ultrasound-guided abdominal paracentesis."),["49083"]);
  assert.deepEqual(activeCodes("PROCEDURE: Ultrasound-guided renal nephrostomy catheter placement."),["50432"]);
  assert.deepEqual(activeCodes("PROCEDURE: Diagnostic ultrasound abdomen. Ultrasound-guided abdominal paracentesis.").sort(),["49083","76700"]);
  assert.deepEqual(activeCodes("PROCEDURE: IVC filter removal. A sheath was placed and the filter retrieved intact."),["37193"]);
  assert.deepEqual(activeCodes("EXAM: CT head without contrast; MRI brain with contrast.\nTECHNIQUE: The MRI was canceled before the procedure began."),["70450"]);
});

test("CMS CY2026 national non-QP and QP prices use the selected component and site",()=>{
  const text="EXAM: CT head without IV contrast.";
  const year=2026,pos="office";
  for(const [posture,nonQP,qp] of [
    ["professional",39.41,39.61],["technical",67.14,67.47],["global",106.55,107.08]
  ]){
    const estimate=score(text,{year,pos,posture}).reimbursement;
    assert.equal(estimate.total,nonQP,posture);
    assert.equal(estimate.fee_release,"RVU26D");
    assert.equal(estimate.conversion_factor,33.4009);
    assert.equal(score(text,{year,pos,posture,qp:true}).reimbursement.total,qp);
  }
  assert.equal(score(text,{year,pos:"facility",posture:"global"}).reimbursement.total,null);
  const hist=score(text,{year:2025}).reimbursement;
  assert.equal(hist.total,38.82);
  assert.equal(hist.conversion_factor,32.3465);
});
test("the service date picks an exact quarter and unsupported dates stay unpriced",()=>{
  const report="EXAM: CT abdomen and pelvis with IV contrast.";
  for(const [serviceDate,release] of [["2026-01-01","RVU26A"],["2026-04-01","RVU26B"],["2026-07-01","RVU26C"],["2026-10-01","RVU26D"]]){
    assert.equal(score(report,{serviceDate}).reimbursement.fee_release,release);
  }
  for(const options of [{serviceDate:"2026-02-30"},{serviceDate:"2024-11-30"},{year:2027},{year:null}]){
    const result=score(report,options);
    assert.deepEqual(Array.from(result.lines,l=>l.code),["74177"]);
    assert.equal(result.reimbursement.total,null);
    assert.equal(result.reimbursement.per[0].allowance,null);
    assert.equal(result.lines[0].work_rvu,null);
  }
  assert.equal(score(report,{year:2026,serviceDate:"2025-12-31"}).reimbursement.fee_release,"RVU25D");
});

test("fee controls update the estimate and code lookup together",()=>{
  const fields=new Map();
  const getElementById=id=>{
    if(!fields.has(id)) fields.set(id,{style:{},value:"",textContent:"",innerHTML:""});
    return fields.get(id);
  };
  const window={};
  const env=vm.createContext({window,document:{getElementById}});
  getElementById("coding-input").value="EXAM: CT head without IV contrast.";
  getElementById("coding-year").value="2026";
  getElementById("coding-posture").value="professional";
  getElementById("coding-pos").value="facility";
  getElementById("rvuref-q").value="70450";
  vm.runInContext(scripts.find(script=>script.includes("window.RVU_REFERENCE =")),env);
  vm.runInContext(engine,env);
  window.codingSetConfig();
  assert.equal(getElementById("coding-total").textContent,"$39.41");
  assert.match(getElementById("rvuref-results").innerHTML,/\$39\.41/);
  getElementById("coding-qp").value="qp";
  window.codingSetConfig();
  assert.equal(getElementById("coding-total").textContent,"$39.61");
  getElementById("coding-service-date").value="2026-04-12";
  window.codingSetConfig("date");
  assert.match(getElementById("coding-fee-caption").textContent,/RVU26B/);
  getElementById("coding-year").value="2025";
  window.codingSetConfig("year");
  assert.equal(getElementById("coding-service-date").value,"");
  assert.equal(getElementById("coding-qp").disabled,true);
  assert.equal(getElementById("coding-total").textContent,"$38.82");
  getElementById("coding-service-date").value="2027-01-01";
  window.codingSetConfig("date");
  assert.equal(getElementById("coding-total").textContent,"Fee unavailable");
  assert.match(getElementById("rvuref-profile").textContent,/Unsupported fee year 2027/);
  assert.doesNotMatch(getElementById("rvuref-results").innerHTML,/\$[\d.]+/);
});
test("site and component restrictions survive a single diagnostic or surgical estimate",()=>{
  const report="PROCEDURE: Liver biopsy.";
  assert.equal(score(report,{year:2026,pos:"facility",posture:"professional"}).reimbursement.total,76.49);
  assert.equal(score(report,{year:2026,pos:"office",posture:"professional"}).reimbursement.total,287.92);
  assert.equal(score(report,{year:2026,pos:"office",posture:"technical"}).reimbursement.total,null);
  const cta="EXAM: CTA head with IV contrast.";
  assert.equal(score(cta,{year:2026,pos:"office",posture:"global"}).reimbursement.total,259.52);
});
