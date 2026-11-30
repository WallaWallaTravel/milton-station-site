import { BLANK_FORM_URL } from "./config.js";

// Ruled-line positions on Oregon DOR 150-800-002 (Rev. 03-17), PDF points,
// origin at the bottom-left of the 612×792 page. Text is drawn on these lines
// because the multiline fields sit across the form’s writing rules.
const PROPERTY_RULES = [482.34, 459.02, 438.22, 415.43];
const GOODS_RULES = [333.26, 311.57, 290.51, 268.19, 246.14, 224.45, 200.85];
const TEXT_X = 56;
const TEXT_WIDTH = 490;
// Sits on the signature rule, under the “Name of person signing” label and
// left of the date. The name label occupies the space just below the name rule.
const SIGNATURE = { x: 58, y: 60.5, maxWidth: 290, maxHeight: 16 };

let blankPromise;

export function loadBlankForm() {
  if (!blankPromise) {
    blankPromise = fetch(BLANK_FORM_URL).then(async (response) => {
      if (!response.ok) throw new Error("Could not load the blank Oregon form.");
      return response.arrayBuffer();
    });
  }
  return blankPromise;
}

function pdfLib() {
  const lib = globalThis.PDFLib;
  if (!lib) throw new Error("The PDF library did not load. Refresh the page.");
  return lib;
}

function wrapLines(font, text, size, maxWidth) {
  const words = String(text || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    const trial = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(trial, size) <= maxWidth) {
      current = trial;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawOnRules(page, font, text, rules, rgb) {
  const clean = String(text || "").trim();
  if (!clean) return;
  for (let size = 10; size >= 8; size -= 0.5) {
    const lines = wrapLines(font, clean, size, TEXT_WIDTH);
    if (lines.length > rules.length) continue;
    lines.forEach((line, index) => {
      page.drawText(line, {
        x: TEXT_X,
        y: rules[index] + 3.6,
        size,
        font,
        color: rgb(0.08, 0.1, 0.14),
      });
    });
    return;
  }
  throw new Error("That description is too long for the official form. Shorten it and try again.");
}

function fitField(field, font, text, maxWidth) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  let size = 10;
  while (size > 7 && font.widthOfTextAtSize(value, size) > maxWidth) size -= 0.5;
  field.setText(value);
  field.setFontSize(size);
}

/**
 * Fill Oregon Form 150-800-002 and return PDF bytes.
 * signaturePng is a PNG Uint8Array, or null to leave the signature line blank.
 */
export async function fillResaleCertificate(input) {
  const { PDFDocument, StandardFonts, rgb, PDFName } = pdfLib();
  const blank = input.blankBytes || (await loadBlankForm());
  const doc = await PDFDocument.load(blank);
  const form = doc.getForm();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.getPages()[0];

  fitField(form.getTextField("Text1"), font, input.purchaserName, 320);
  fitField(form.getTextField("Text2"), font, input.registryNumber, 150);
  fitField(form.getTextField("Text3"), font, input.address, 360);
  fitField(form.getTextField("Text4"), font, input.phone, 114);
  form.getRadioGroup("Group1").select(input.onlyOregonLocation === false ? "Choice7" : "Choice6");
  fitField(form.getTextField("Text7"), font, input.signerName, 290);
  fitField(form.getTextField("Text8"), font, input.signerTitle, 170);
  fitField(form.getTextField("Text9"), font, input.signedOnDisplay, 160);
  form.updateFieldAppearances(font);

  drawOnRules(page, font, input.propertySold, PROPERTY_RULES, rgb);
  drawOnRules(page, font, input.goodsDescription, GOODS_RULES, rgb);

  if (input.signaturePng && input.signaturePng.byteLength) {
    const image = await doc.embedPng(input.signaturePng);
    const scale = Math.min(SIGNATURE.maxWidth / image.width, SIGNATURE.maxHeight / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    page.drawImage(image, {
      x: SIGNATURE.x,
      y: SIGNATURE.y,
      width,
      height,
    });
  }

  form.flatten();
  // Flatten leaves dangling radio-button annotations that some readers reject.
  page.node.delete(PDFName.of("Annots"));
  // The blank form’s Clear button is baked in by flatten. Cover it; a signed
  // certificate should not show a control that no longer does anything.
  page.drawRectangle({
    x: 501.5,
    y: 749,
    width: 98,
    height: 38,
    color: rgb(1, 1, 1),
  });
  return doc.save();
}

export function dataUrlToBytes(dataUrl) {
  const parts = String(dataUrl || "").split(",");
  if (parts.length < 2) return null;
  const binary = atob(parts[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
