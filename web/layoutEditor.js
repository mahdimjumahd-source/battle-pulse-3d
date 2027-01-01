const LAYOUT_KEY = "battle_pulse_button_layout_v1";

export const EDITABLE_CONTROLS = [
  { id: "joystick-base", label: "عصا التحكم" },
  { id: "btn-fire", label: "إطلاق النار" },
  { id: "btn-fire-left", label: "إطلاق يسار" },
  { id: "btn-sprint", label: "جري سريع" },
  { id: "btn-ads", label: "تصويب (ADS)" },
  { id: "btn-jump", label: "قفز" },
  { id: "btn-crouch", label: "انحناء/انزلاق" },
  { id: "btn-reload", label: "إعادة تعبئة" },
  { id: "btn-grenade", label: "قنبلة" },
  { id: "btn-camera-touch", label: "منظور (FPS/TPP)" },
];

export function defaultLayout() {
  return {
    globalScale: 1.0,
    opacity: 0.9,
    offsets: {}, // id -> { x, y }
    scales: {},  // id -> number
  };
}

export function loadButtonLayout() {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "null");
    if (!raw || typeof raw !== "object") return defaultLayout();
    return {
      globalScale: typeof raw.globalScale === "number" ? Math.max(0.7, Math.min(1.45, raw.globalScale)) : 1.0,
      opacity: typeof raw.opacity === "number" ? Math.max(0.25, Math.min(1.0, raw.opacity)) : 0.9,
      offsets: raw.offsets && typeof raw.offsets === "object" ? raw.offsets : {},
      scales: raw.scales && typeof raw.scales === "object" ? raw.scales : {},
    };
  } catch {
    return defaultLayout();
  }
}

export function saveButtonLayout(layout) {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {}
}

export function applyButtonLayout(layout) {
  const safe = layout || defaultLayout();
  const touchRoot = document.getElementById("touch-controls");
  if (touchRoot) {
    touchRoot.style.setProperty("--btn-opacity", String(safe.opacity));
  }

  EDITABLE_CONTROLS.forEach(({ id }) => {
    const el = document.getElementById(id);
    if (!el) return;
    const off = safe.offsets?.[id];
    const scale = typeof safe.scales?.[id] === "number" ? safe.scales[id] : safe.globalScale;
    const dx = off && typeof off.x === "number" ? off.x : 0;
    const dy = off && typeof off.y === "number" ? off.y : 0;
    el.style.setProperty("--drag-x", `${dx}px`);
    el.style.setProperty("--drag-y", `${dy}px`);
    el.style.setProperty("--btn-scale", String(scale));
    el.style.opacity = String(safe.opacity);
    el.style.translate = `${dx}px ${dy}px`;
    el.style.scale = String(scale);
  });
}

export class ButtonLayoutEditor {
  constructor(onChange = () => {}) {
    this.layout = loadButtonLayout();
    this.onChange = onChange;
    this.editing = false;
    this.selectedId = "btn-fire";
    this.dragState = null;
    this.boundListeners = [];
  }

  apply() {
    applyButtonLayout(this.layout);
  }

  setGlobalScale(val) {
    const s = Math.max(0.7, Math.min(1.4, Number(val) || 1.0));
    this.layout.globalScale = s;
    saveButtonLayout(this.layout);
    this.apply();
    this.onChange(this.layout);
  }

  setSelectedScale(val) {
    const s = Math.max(0.7, Math.min(1.45, Number(val) || 1.0));
    if (this.selectedId) {
      this.layout.scales[this.selectedId] = s;
    } else {
      this.layout.globalScale = s;
    }
    saveButtonLayout(this.layout);
    this.apply();
    this.onChange(this.layout);
  }

  setOpacity(val) {
    const o = Math.max(0.25, Math.min(1.0, Number(val) || 0.9));
    this.layout.opacity = o;
    saveButtonLayout(this.layout);
    this.apply();
    this.onChange(this.layout);
  }

  reset() {
    this.layout = defaultLayout();
    saveButtonLayout(this.layout);
    EDITABLE_CONTROLS.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el) {
        el.style.left = "";
        el.style.top = "";
        el.style.bottom = "";
      }
    });
    this.apply();
    this.onChange(this.layout);
  }

  enter() {
    if (this.editing) return;
    this.editing = true;
    document.body.classList.add("editing-layout");
    const touchEl = document.getElementById("touch-controls");
    if (touchEl) touchEl.classList.remove("hidden");
    const bar = document.getElementById("layout-editor-bar");
    if (bar) bar.classList.remove("hidden");

    this.select(this.selectedId || "btn-fire");
    this.bindDragHandlers();
    this.syncToolbar();
  }

  exit() {
    if (!this.editing) return;
    this.editing = false;
    this.unbindDragHandlers();
    document.body.classList.remove("editing-layout");
    EDITABLE_CONTROLS.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (el) el.classList.remove("layout-selected");
    });
    const bar = document.getElementById("layout-editor-bar");
    if (bar) bar.classList.add("hidden");
    saveButtonLayout(this.layout);
    this.apply();
  }

  select(id) {
    this.selectedId = id;
    EDITABLE_CONTROLS.forEach(({ id: cid }) => {
      const el = document.getElementById(cid);
      if (el) el.classList.toggle("layout-selected", cid === id);
    });
    this.syncToolbar();
  }

  syncToolbar() {
    const labelEl = document.getElementById("le-selected-name");
    const meta = EDITABLE_CONTROLS.find((c) => c.id === this.selectedId);
    if (labelEl) labelEl.textContent = meta ? meta.label : "الكل";

    const sizeInput = document.getElementById("le-size-slider");
    const curScale = typeof this.layout.scales[this.selectedId] === "number"
      ? this.layout.scales[this.selectedId]
      : this.layout.globalScale;
    if (sizeInput) sizeInput.value = String(curScale.toFixed(2));

    const opInput = document.getElementById("le-opacity-slider");
    if (opInput) opInput.value = String(this.layout.opacity.toFixed(2));
  }

  bindDragHandlers() {
    this.unbindDragHandlers();
    EDITABLE_CONTROLS.forEach(({ id }) => {
      const el = document.getElementById(id);
      if (!el) return;

      const onDown = (e) => {
        if (!this.editing) return;
        e.preventDefault();
        e.stopPropagation();
        this.select(id);
        const off = this.layout.offsets[id] || { x: 0, y: 0 };
        this.dragState = {
          id,
          el,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          baseX: off.x || 0,
          baseY: off.y || 0,
        };
        try { el.setPointerCapture(e.pointerId); } catch {}
      };

      const onMove = (e) => {
        if (!this.dragState || this.dragState.id !== id || this.dragState.pointerId !== e.pointerId) return;
        e.preventDefault();
        const dx = this.dragState.baseX + (e.clientX - this.dragState.startX);
        const dy = this.dragState.baseY + (e.clientY - this.dragState.startY);
        this.layout.offsets[id] = { x: Math.round(dx), y: Math.round(dy) };
        el.style.translate = `${Math.round(dx)}px ${Math.round(dy)}px`;
      };

      const onUp = (e) => {
        if (this.dragState && this.dragState.id === id && this.dragState.pointerId === e.pointerId) {
          this.dragState = null;
          saveButtonLayout(this.layout);
          this.onChange(this.layout);
        }
      };

      el.addEventListener("pointerdown", onDown);
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerup", onUp);
      el.addEventListener("pointercancel", onUp);
      this.boundListeners.push({ el, onDown, onMove, onUp });
    });
  }

  unbindDragHandlers() {
    this.boundListeners.forEach(({ el, onDown, onMove, onUp }) => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
    });
    this.boundListeners = [];
    this.dragState = null;
  }
}
