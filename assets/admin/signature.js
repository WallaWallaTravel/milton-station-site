function trimCanvas(source) {
  const context = source.getContext("2d", { willReadFrequently: true });
  const { width, height } = source;
  const pixels = context.getImageData(0, 0, width, height).data;
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let found = false;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] > 12) {
        found = true;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (!found) return null;
  const pad = 12;
  const left = Math.max(0, minX - pad);
  const top = Math.max(0, minY - pad);
  const cropWidth = Math.min(width - left, maxX - minX + 1 + pad * 2);
  const cropHeight = Math.min(height - top, maxY - minY + 1 + pad * 2);
  const trimmed = document.createElement("canvas");
  trimmed.width = cropWidth;
  trimmed.height = cropHeight;
  trimmed.getContext("2d").drawImage(source, left, top, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
  return trimmed.toDataURL("image/png");
}

export async function renderTypedSignature(name) {
  const text = String(name || "").trim();
  if (!text) return null;
  if (document.fonts && document.fonts.load) {
    try {
      await document.fonts.load("96px 'Great Vibes'");
    } catch (error) {
      /* The canvas falls back to a generic script face. */
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 320;
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#1a1a1a";
  context.textBaseline = "middle";
  let size = 108;
  const family = "'Great Vibes', 'Segoe Script', 'Brush Script MT', cursive";
  context.font = `${size}px ${family}`;
  while (size > 46 && context.measureText(text).width > canvas.width - 64) {
    size -= 4;
    context.font = `${size}px ${family}`;
  }
  context.fillText(text, 28, canvas.height * 0.58);
  return trimCanvas(canvas);
}

export function mountSignature(root, { getName, onChange }) {
  const typed = root.querySelector("[data-signature-typed]");
  const draw = root.querySelector("[data-signature-draw]");
  const savedImg = root.querySelector("[data-signature-saved]");
  const drawWrap = root.querySelector("[data-signature-draw-wrap]");
  const savedWrap = root.querySelector("[data-signature-saved-wrap]");
  const clearButton = root.querySelector("[data-signature-clear]");
  const modes = [...root.querySelectorAll('input[name="signature_mode"]')];
  const savedMode = modes.find((input) => input.value === "saved");
  let savedUrl = "";
  let savedKind = "typed";
  let drawDirty = false;

  const typedContext = typed.getContext("2d");
  const drawContext = draw.getContext("2d");
  let drawing = false;
  let last = null;

  function mode() {
    const selected = modes.find((input) => input.checked);
    return selected ? selected.value : "typed";
  }

  function paintTyped(dataUrl) {
    typedContext.clearRect(0, 0, typed.width, typed.height);
    if (!dataUrl) return;
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(typed.width / image.width, typed.height / image.height, 1);
      const width = image.width * scale;
      const height = image.height * scale;
      typedContext.clearRect(0, 0, typed.width, typed.height);
      typedContext.drawImage(image, 24, (typed.height - height) / 2, width, height);
    };
    image.src = dataUrl;
  }

  async function refreshTyped() {
    if (mode() !== "typed") return;
    paintTyped(await renderTypedSignature(getName()));
    if (onChange) onChange();
  }

  function showMode() {
    const current = mode();
    typed.hidden = current !== "typed";
    drawWrap.hidden = current !== "drawn";
    savedWrap.hidden = current !== "saved";
    if (current === "typed") refreshTyped();
  }

  modes.forEach((input) => input.addEventListener("change", showMode));

  const nameSource = root.closest("form")?.querySelector("[name='signer_name'], [name='display_name']");
  if (nameSource) nameSource.addEventListener("input", refreshTyped);

  function pointerPosition(event) {
    const rect = draw.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * draw.width,
      y: ((event.clientY - rect.top) / rect.height) * draw.height,
    };
  }

  draw.addEventListener("pointerdown", (event) => {
    drawing = true;
    draw.setPointerCapture(event.pointerId);
    last = pointerPosition(event);
  });
  draw.addEventListener("pointermove", (event) => {
    if (!drawing) return;
    const point = pointerPosition(event);
    drawContext.strokeStyle = "#1a1a1a";
    drawContext.lineWidth = 4.5;
    drawContext.lineCap = "round";
    drawContext.lineJoin = "round";
    drawContext.beginPath();
    drawContext.moveTo(last.x, last.y);
    drawContext.lineTo(point.x, point.y);
    drawContext.stroke();
    last = point;
    drawDirty = true;
  });
  function stopDrawing(event) {
    if (!drawing) return;
    drawing = false;
    if (event.pointerId != null) {
      try { draw.releasePointerCapture(event.pointerId); } catch (error) { /* already released */ }
    }
    if (onChange) onChange();
  }
  draw.addEventListener("pointerup", stopDrawing);
  draw.addEventListener("pointercancel", stopDrawing);

  clearButton.addEventListener("click", () => {
    drawContext.clearRect(0, 0, draw.width, draw.height);
    drawDirty = false;
    if (onChange) onChange();
  });

  async function activeDataUrl() {
    if (mode() === "saved") return savedUrl || null;
    if (mode() === "drawn") {
      if (!drawDirty) return null;
      return trimCanvas(draw);
    }
    return renderTypedSignature(getName());
  }

  return {
    async pngBytes() {
      const dataUrl = await activeDataUrl();
      if (!dataUrl) return null;
      const binary = atob(dataUrl.split(",")[1]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return { bytes, dataUrl, kind: mode() === "drawn" ? "drawn" : mode() === "saved" ? savedKind : "typed" };
    },
    setSaved(dataUrl, kind) {
      savedUrl = dataUrl || "";
      savedKind = kind === "drawn" ? "drawn" : "typed";
      savedMode.disabled = !savedUrl;
      savedImg.src = savedUrl;
      savedImg.hidden = !savedUrl;
      if (savedUrl) {
        savedMode.checked = true;
        showMode();
      }
    },
    refreshTyped,
    kind() {
      return mode() === "drawn" ? "drawn" : "typed";
    },
  };
}
