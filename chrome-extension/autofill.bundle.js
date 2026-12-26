(() => {
  var __defProp = Object.defineProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // ../auto_apply/field_probe.js
  (() => {
    if (globalThis.__tcvFieldProbe) return;
    const txt = (n) => n && n.textContent ? n.textContent.replace(/\s+/g, " ").trim() : "";
    const attr = (n, a) => (n && n.getAttribute && n.getAttribute(a) || "").trim();
    const isEditable = (n) => !!n && (n.isContentEditable === true || n.hasAttribute && n.hasAttribute("contenteditable") && attr(n, "contenteditable").toLowerCase() !== "false");
    function resolve2(pair) {
      if (!pair || !pair[1]) return null;
      const kind = pair[0], sel = pair[1];
      const byXPath = () => {
        try {
          const r = document.evaluate(sel, document, null, 9, null);
          return r ? r.singleNodeValue : null;
        } catch (e) {
          return null;
        }
      };
      const byCss = () => {
        try {
          return document.querySelector(sel);
        } catch (e) {
          return null;
        }
      };
      let n = kind === "xpath" ? byXPath() || byCss() : byCss() || byXPath();
      while (n && n.nodeType !== 1) n = n.parentNode;
      return n && n.nodeType === 1 ? n : null;
    }
    const CONTROL_SEL = 'select, textarea, input:not([type="hidden"]):not([type="file"]), [role="combobox"], [contenteditable="true"]';
    function control(n) {
      if (!n) return null;
      const tag = (n.tagName || "").toLowerCase();
      if (tag === "label") {
        const f = attr(n, "for");
        if (f) {
          let t = null;
          try {
            t = document.getElementById(f);
          } catch (e) {
          }
          if (t) return t;
        }
        const inner = n.querySelector(CONTROL_SEL);
        if (inner) return inner;
      }
      if (tag === "input" || tag === "select" || tag === "textarea") return n;
      if (comboFrame(n)) return only(n) || n;
      if (attr(n, "role") === "combobox" || isEditable(n)) return n;
      if (tag === "button" && attr(n, "aria-haspopup") === "listbox") return n;
      const own = only(n);
      if (own) return own;
      const wide = n.closest && n.closest('fieldset, [class*="field"], [class*="form-group"]');
      return wide && only(wide) || null;
    }
    function only(n) {
      let found;
      try {
        found = n.querySelectorAll(CONTROL_SEL);
      } catch (e) {
        return null;
      }
      if (!found) return null;
      const own = Array.prototype.filter.call(found, (x) => !comboFrame(x));
      return own.length === 1 ? own[0] : null;
    }
    function comboFrame(el) {
      if (!el || attr(el, "role") !== "combobox") return false;
      const tag = (el.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea") return false;
      try {
        return !!el.querySelector('input:not([type="hidden"]), textarea');
      } catch (e) {
        return false;
      }
    }
    function comboFrameOf(el) {
      let n = el && el.parentElement;
      for (let depth = 0; n && depth < 6; depth++, n = n.parentElement) {
        if (comboFrame(n)) return n;
        if (isFormLevel2(n)) break;
      }
      return null;
    }
    const LABEL_HELP_SEL = '.extra-information, [role="tooltip"], [class*="tooltip" i]';
    function labelText(node) {
      let clone = null;
      try {
        if (!node.querySelector(LABEL_HELP_SEL)) return txt(node);
        clone = node.cloneNode(true);
        const help = clone.querySelectorAll(LABEL_HELP_SEL);
        for (let i = 0; i < help.length; i++) help[i].remove();
      } catch (e) {
        return txt(node);
      }
      return txt(clone) || txt(node);
    }
    function leverQuestion(el) {
      const block = el && el.closest && el.closest(".application-question");
      const label = block && block.querySelector(".application-label");
      return label ? labelText(label) : "";
    }
    function labelBehindPrompt(el, aria) {
      const prompt = aria === attr(el, "data-placeholder") || aria === attr(el, "placeholder") || PLACEHOLDER_OPTION_RE2.test(aria);
      const id = attr(el, "id");
      if (!prompt || !id) return "";
      let lab = null;
      try {
        lab = document.querySelector('label[for="' + id.replace(/["\\]/g, "\\$&") + '"]');
      } catch (e) {
      }
      return lab ? labelText(lab) : "";
    }
    function labelFor(el) {
      if (!el) return "";
      const aria = attr(el, "aria-label");
      if (aria) return labelBehindPrompt(el, aria) || aria;
      const by = attr(el, "aria-labelledby");
      if (by) {
        const t = by.split(/\s+/).map((id2) => {
          let e = null;
          try {
            e = document.getElementById(id2);
          } catch (x) {
          }
          return e ? labelText(e) : "";
        }).filter(Boolean).join(" ");
        if (t) return t;
      }
      const id = attr(el, "id");
      if (id) {
        let lab = null;
        try {
          lab = document.querySelector('label[for="' + id.replace(/["\\]/g, "\\$&") + '"]');
        } catch (e) {
        }
        if (lab) return labelText(lab);
      }
      const anc = el.closest && el.closest("label");
      if (anc) return labelText(anc);
      const sibling = siblingLabel(el);
      if (sibling) return sibling;
      const fs = el.closest && el.closest("fieldset");
      if (fs) {
        const lg = fs.querySelector("legend");
        if (lg) return txt(lg);
      }
      return wrapperText(el) || attr(el, "placeholder");
    }
    const WRAPPER_DROP_SEL = 'input, select, textarea, button, [role="listbox"], [role="option"], [role="alert"], [aria-live], [class*="error" i], [class*="helper" i], [class*="hint" i]';
    const WRAPPER_TEXT_LEVELS = 10;
    function wrapperText(el) {
      let n = el.parentElement;
      for (let depth = 0; n && depth < WRAPPER_TEXT_LEVELS; depth++, n = n.parentElement) {
        if (only(n) !== el || isFormLevel2(n)) break;
        let clone = null;
        try {
          clone = n.cloneNode(true);
          const drop = clone.querySelectorAll(WRAPPER_DROP_SEL);
          for (let i = 0; i < drop.length; i++) drop[i].remove();
        } catch (e) {
          return "";
        }
        const t = txt(clone);
        if (t && /[a-z]{2}/i.test(t)) return t.length <= 200 ? t : "";
      }
      return "";
    }
    function siblingLabel(el) {
      let n = el.parentElement, depth = 0;
      while (n && depth < 3) {
        if (only(n) !== el) break;
        if (isFormLevel2(n)) break;
        let labels = null;
        try {
          labels = n.querySelectorAll("label");
        } catch (e) {
          labels = null;
        }
        if (labels) {
          for (let i = 0; i < labels.length; i++) {
            if (labels[i].querySelector(CONTROL_SEL)) continue;
            const t = txt(labels[i]);
            if (t) return t;
          }
        }
        const prev = n.previousElementSibling;
        if (prev && (prev.tagName || "").toLowerCase() === "label" && !prev.querySelector(CONTROL_SEL)) {
          const t = txt(prev);
          if (t) return t;
        }
        n = n.parentElement;
        depth++;
      }
      return "";
    }
    function rsContainer(el) {
      let n = el.parentElement, depth = 0, best = null;
      while (n && depth < 5) {
        if (only(n) !== el) break;
        const cls = n.className && String(n.className) || "";
        if (/container|control|select|field/i.test(cls)) best = n;
        n = n.parentElement;
        depth++;
      }
      return best;
    }
    function isFormLevel2(n) {
      if (!n) return true;
      const tag = (n.tagName || "").toLowerCase();
      return tag === "form" || tag === "body" || tag === "main" || attr(n, "role") === "form";
    }
    function hasAnyValue(el) {
      if (!el) return false;
      const type = attr(el, "type").toLowerCase();
      if (type === "radio" || type === "checkbox") return !!el.checked;
      if (isEditable(el)) return !!txt(el);
      return !!(el.value != null && String(el.value).trim());
    }
    function isInvalid(el) {
      if (!el) return false;
      if (attr(el, "aria-invalid") === "true") return true;
      try {
        if (el.willValidate && !el.checkValidity() && hasAnyValue(el)) return true;
      } catch (e) {
      }
      let n = el.parentElement, depth = 0;
      while (n && depth < 4) {
        if (only(n) !== el) break;
        if (isFormLevel2(n)) break;
        let errs = null;
        try {
          errs = n.querySelectorAll('[class*="error"], [class*="invalid"], [role="alert"]');
        } catch (e) {
          errs = null;
        }
        if (errs) {
          for (let i = 0; i < errs.length; i++) {
            if (txt(errs[i])) return true;
          }
        }
        n = n.parentElement;
        depth++;
      }
      return false;
    }
    function describeEl(el) {
      if (!el) return null;
      const tag = (el.tagName || "").toLowerCase();
      const type = attr(el, "type").toLowerCase();
      const name = attr(el, "name");
      const id = attr(el, "id");
      const label = leverQuestion(el) || labelFor(el);
      let kind = tag, ident = "", value = "", filled = false;
      if (tag === "input" && (type === "radio" || type === "checkbox")) {
        kind = type;
        let group = [el];
        if (name) {
          try {
            group = Array.prototype.slice.call(
              document.querySelectorAll('input[type="' + type + '"]')
            ).filter((x) => x.name === name);
          } catch (e) {
            group = [el];
          }
        }
        const checked = group.filter((x) => x.checked);
        filled = checked.length > 0;
        value = checked.map((x) => labelFor(x) || x.value || "").filter(Boolean).join(" | ");
        ident = name || label || id;
      } else if (tag === "select") {
        kind = "select";
        const opt = el.selectedIndex >= 0 && el.options ? el.options[el.selectedIndex] : null;
        value = opt ? optionText(opt) : "";
        filled = !!(el.value && String(el.value).trim()) && !!value;
        ident = name || label || id;
      } else if (isEditable(el)) {
        kind = "contenteditable";
        value = txt(el);
        filled = !!value;
        ident = label || name || id;
      } else if (tag === "input" && workdayMultiselect(el)) {
        kind = "combobox";
        const box = workdayMultiselect(el);
        let items = [];
        try {
          items = Array.prototype.slice.call(box.querySelectorAll('[data-automation-id="selectedItem"]'));
        } catch (e) {
          items = [];
        }
        value = items.map(txt).filter(Boolean).join(" | ");
        filled = !!value;
        ident = name || label || id;
      } else if (tag === "button" && attr(el, "aria-haspopup") === "listbox") {
        kind = "combobox";
        const shown = txt(el);
        value = shown && !PLACEHOLDER_OPTION_RE2.test(shown) && !/^(select one|none selected|choose one)$/i.test(shown) ? shown : "";
        filled = !!value;
        const own = buttonLabel(el, shown);
        ident = name || attr(el, "data-automation-id") || own || id;
        return {
          ident,
          kind,
          label: own,
          value,
          filled,
          invalid: attr(el, "aria-invalid") === "true",
          required: /\*/.test(own) || /\brequired\b/i.test(attr(el, "aria-label")) || attr(el, "aria-required") === "true",
          options: null
        };
      } else if (tag === "textarea" || tag === "input" || attr(el, "role") === "combobox") {
        const frame = tag === "input" ? comboFrameOf(el) : null;
        const cont = rsContainer(el) || frame;
        const single = cont && cont.querySelector('[class*="singleValue"], [class*="single-value"], [class*="multiValue"], [class*="multi-value"]');
        const ph = cont && cont.querySelector('[class*="placeholder"]');
        const hidden = cont && cont.querySelector('input[type="hidden"][name]');
        const isCombo = !!(single || ph || attr(el, "role") === "combobox" || attr(el, "aria-haspopup") === "listbox" || frame);
        if (isCombo && cont) {
          kind = "combobox";
          if (single) {
            value = txt(single);
          } else if (hidden && hidden.value) {
            value = String(hidden.value).trim();
          } else if (/\brcmpaginatedselectinput\b/.test(String(el.className || ""))) {
            const title = String(attr(el, "title") || "").trim();
            const asked = [label, attr(el, "aria-label"), attr(el, "placeholder"), "No Selection"].map((s) => String(s || "").trim().toLowerCase());
            value = title && asked.indexOf(title.toLowerCase()) < 0 && !/…$/.test(title) ? title : "";
          } else if (String(el.value || "").trim() && attr(el, "aria-expanded") === "false" && attr(el, "role") === "combobox") {
            value = String(el.value).trim();
          } else if (frame && String(el.value || "").trim() && attr(frame, "aria-expanded") === "false") {
            value = String(el.value).trim();
          } else if (ph) {
            value = "";
          } else if (cont.querySelector('[role="option"], [role="listbox"], [class*="menu"]')) {
            value = "";
          } else {
            const shown = txt(cont);
            value = label && shown.indexOf(label) === 0 ? shown.slice(label.length).trim() : shown;
          }
          filled = !!value;
          ident = (hidden ? attr(hidden, "name") : "") || name || label || id;
        } else {
          kind = tag === "textarea" ? "textarea" : "text";
          value = String(el.value || "").trim();
          filled = !!value;
          ident = name || label || id;
        }
      } else {
        value = txt(el);
        filled = !!value;
        ident = name || label || id;
      }
      if (!ident) return null;
      return {
        ident,
        kind,
        label,
        value,
        filled: !!filled,
        invalid: isInvalid(el),
        required: requiredFor(el),
        options: optionsFor(el)
      };
    }
    function requiredFor(el) {
      if (!el) return false;
      if (el.required === true) return true;
      if (attr(el, "aria-required") === "true") return true;
      if (/^(y|yes|true)$/i.test(attr(el, "data-required"))) return true;
      const lab = labelFor(el);
      if (/\*/.test(lab) || /\(required\)/i.test(lab)) return true;
      let n = el.parentElement, depth = 0;
      while (n && depth < 3) {
        if (only(n) !== el) break;
        if (isFormLevel2(n)) break;
        try {
          if (n.querySelector('[class*="required"], abbr[title*="required" i]')) return true;
        } catch (e) {
        }
        n = n.parentElement;
        depth++;
      }
      return false;
    }
    const PLACEHOLDER_OPTION_RE2 = /^(select|choose|please select)\b.*\.{0,3}$|^--+$/i;
    function optionText(opt) {
      return txt(opt) || attr(opt, "label");
    }
    function optionsFor(el) {
      if (!el || (el.tagName || "").toLowerCase() !== "select") return null;
      const widget = el.closest && el.closest(".multiselect, .multi-select");
      if (widget && widget.querySelector(".singleselect-search, .multiselect-search")) return [];
      const out = [], opts = el.options || [];
      for (let i = 0; i < opts.length; i++) {
        const label = optionText(opts[i]);
        if (!label || PLACEHOLDER_OPTION_RE2.test(label)) continue;
        const raw = opts[i].value;
        if (!txt(opts[i]) && !(raw != null && String(raw).trim())) continue;
        const value = raw != null && String(raw).trim() ? String(raw) : label;
        if (!value) continue;
        out.push({ value, label });
      }
      return out;
    }
    function fieldWrapper(el) {
      if (!el) return null;
      if (rsContainer(el)) return rsContainer(el);
      let wide = null;
      try {
        wide = el.closest('[data-automation-id^="formField"], label, [class*="field"], [class*="form-group"]');
      } catch (e) {
      }
      if (!wide) {
        try {
          wide = el.closest('[class*="MuiCheckbox-root"], [class*="MuiRadio-root"]');
        } catch (e) {
        }
      }
      return wide || el;
    }
    function workdayMultiselect(el) {
      if (!el || !el.closest) return null;
      let inner = null;
      try {
        inner = el.closest('[data-automation-id="multiselectInputContainer"]');
      } catch (e) {
      }
      if (!inner) return null;
      let box = null;
      try {
        box = el.closest('[data-automation-id="multiSelectContainer"]') || el.closest('[data-automation-id^="formField"]');
      } catch (e) {
      }
      return box || inner;
    }
    function buttonLabel(el, shown) {
      const id = attr(el, "id");
      if (id) {
        let lab = null;
        try {
          lab = document.querySelector('label[for="' + id.replace(/["\\]/g, "\\$&") + '"]');
        } catch (e) {
        }
        if (lab && txt(lab)) return txt(lab);
      }
      const by = attr(el, "aria-labelledby");
      if (by) {
        const t = by.split(/\s+/).map((ref) => {
          let e = null;
          try {
            e = document.getElementById(ref);
          } catch (x) {
          }
          return e ? txt(e) : "";
        }).filter(Boolean).join(" ");
        if (t) return t;
      }
      let wrap = null;
      try {
        wrap = el.closest('[data-automation-id^="formField"]');
      } catch (e) {
      }
      if (wrap) {
        const lab = wrap.querySelector("label");
        if (lab && txt(lab)) return txt(lab);
      }
      const q = questionTextAround(el);
      if (q) return q;
      let aria = attr(el, "aria-label");
      if (shown) aria = aria.split(shown).join(" ");
      return aria.replace(/\brequired\b/ig, "").replace(/\s+/g, " ").trim();
    }
    const QUESTION_CONTROL_SEL = 'button[aria-haspopup="listbox"], select, textarea, input:not([type="hidden"]):not([type="file"]):not([type="button"]):not([type="submit"])';
    function questionTextAround(el) {
      let fs = null;
      try {
        fs = el.closest("fieldset");
      } catch (e) {
        fs = null;
      }
      if (fs) {
        let buttons = 0;
        try {
          buttons = fs.querySelectorAll('button[aria-haspopup="listbox"]').length;
        } catch (e) {
          buttons = 2;
        }
        const lg = buttons === 1 ? fs.querySelector("legend") : null;
        const t = lg ? txt(lg) : "";
        if (t && /[a-z]{3}/i.test(t)) return t.slice(0, 600);
      }
      let n = el.parentElement;
      for (let depth = 0; n && depth < 5; depth++, n = n.parentElement) {
        if (isFormLevel2(n)) return "";
        let controls = 0, buttons = 0;
        try {
          buttons = n.querySelectorAll('button[aria-haspopup="listbox"]').length;
          controls = n.querySelectorAll(QUESTION_CONTROL_SEL).length;
        } catch (e) {
          return "";
        }
        if (buttons > 1 || controls > 2) return "";
        let clone = null;
        try {
          clone = n.cloneNode(true);
          const drop = clone.querySelectorAll('button, input, select, textarea, [role="listbox"], [role="option"], [role="alert"], [aria-live], [class*="error" i], [class*="validation" i], [class*="invalid" i], [class*="helper" i], [class*="hint" i], [class*="message" i], [id*="error" i]');
          for (let i = 0; i < drop.length; i++) drop[i].remove();
        } catch (e) {
          return "";
        }
        const t = txt(clone);
        if (/^\s*(this (information|field|question) is required|(this )?(field )?is required|required|please (select|choose|make a selection|answer)(\s+(one|an?\s+(option|value|answer|response|item)|this (question|field)))?(\s+(from (the|this|a) (list|dropdown|options)|below))?|select (one|an option)|choose one)\s*[.*!]*\s*$/i.test(t)) continue;
        if (t && /[a-z]{3}/i.test(t)) return t.slice(0, 600);
      }
      return "";
    }
    function listboxFor(el) {
      if (!el) return null;
      const id = attr(el, "aria-controls") || attr(el, "aria-owns");
      if (id) {
        try {
          const n = document.getElementById(id);
          if (n) return n;
        } catch (e) {
        }
      }
      const cont = rsContainer(el);
      if (cont) {
        try {
          return cont.querySelector('[role="listbox"], [class*="menu"]');
        } catch (e) {
        }
      }
      return null;
    }
    const OPTION_SEL = '[role="option"], [data-automation-id="promptOption"], [id$="_listSelect"] li, .VirtualizedSelectOption';
    function comboGridCells(scope) {
      let cells = [];
      try {
        cells = Array.prototype.slice.call((scope || document).querySelectorAll('[role="grid"] [role="gridcell"]'));
      } catch (e) {
        return [];
      }
      const owned = /* @__PURE__ */ new Map();
      return cells.filter((c) => {
        const grid = c.closest('[role="grid"]');
        if (!grid || !grid.id) return false;
        if (!owned.has(grid)) {
          let owner = null;
          try {
            owner = (grid.ownerDocument || document).querySelector(`[role="combobox"][aria-controls~="${grid.id}"], [role="combobox"][aria-owns~="${grid.id}"]`);
          } catch (e) {
            owner = null;
          }
          owned.set(grid, !!owner);
        }
        return owned.get(grid);
      });
    }
    function optionNodes(scope) {
      let nodes = [];
      try {
        nodes = Array.prototype.slice.call((scope || document).querySelectorAll(OPTION_SEL));
      } catch (e) {
        return [];
      }
      nodes = nodes.concat(comboGridCells(scope));
      return nodes.filter((n) => !nodes.some((o) => o !== n && o.contains(n)));
    }
    function visibleOptionLabels(limit) {
      const cap = limit || 200;
      const nodes = optionNodes(document);
      const out = [];
      for (let i = 0; i < nodes.length && out.length < cap; i++) {
        const t = txt(nodes[i]);
        if (t) out.push(t);
      }
      return out;
    }
    const NON_FIELD_INPUT_TYPES = ["hidden", "file", "submit", "button", "reset", "image"];
    const FILLABLE_SEL = [
      "select",
      "textarea",
      "input" + NON_FIELD_INPUT_TYPES.map((t) => `:not([type="${t}"])`).join(""),
      '[role="combobox"]',
      '[contenteditable="true"]',
      'input[type="file"]',
      // re-added deliberately: a field, but never typed into
      // A <button> that opens a listbox is a dropdown — Workday builds every one of
      // its dropdowns this way. Deliberately NOT added to CONTROL_SEL: that one
      // defines the single-control test the server engine's identity rules rest
      // on, and widening it would change which fields they consider distinct.
      'button[aria-haspopup="listbox"]'
    ].join(", ");
    function fillableIn(root) {
      const els = [], seen = /* @__PURE__ */ new Set();
      let opaqueHosts = 0, shadowRoots = 0;
      const walk = (node, depth) => {
        if (!node || depth > 6) return;
        let found = [];
        try {
          found = Array.prototype.slice.call(node.querySelectorAll(FILLABLE_SEL));
        } catch (e) {
        }
        for (let i = 0; i < found.length; i++) {
          if (comboFrame(found[i])) continue;
          if (!seen.has(found[i])) {
            seen.add(found[i]);
            els.push(found[i]);
          }
        }
        let all = [];
        try {
          all = Array.prototype.slice.call(node.querySelectorAll("*"));
        } catch (e) {
        }
        for (let i = 0; i < all.length; i++) {
          const h = all[i];
          if (h.shadowRoot) {
            shadowRoots++;
            walk(h.shadowRoot, depth + 1);
          } else if (/-/.test(h.tagName || "") && !h.firstElementChild) opaqueHosts++;
        }
      };
      walk(root || document, 0);
      return { elements: els, opaqueHosts, shadowRoots };
    }
    function describe(pair) {
      const node = resolve2(pair);
      if (!node) return null;
      return describeEl(control(node));
    }
    function describeAll(pairs) {
      const out = [];
      for (let i = 0; i < (pairs || []).length; i++) {
        try {
          out.push(describe(pairs[i]));
        } catch (e) {
          out.push(null);
        }
      }
      return out;
    }
    globalThis.__tcvFieldProbe = {
      describe,
      describeAll,
      describeEl,
      control,
      only,
      labelFor,
      leverQuestion,
      rsContainer,
      isInvalid,
      requiredFor,
      optionsFor,
      fieldWrapper,
      listboxFor,
      visibleOptionLabels,
      optionNodes,
      OPTION_SEL,
      workdayMultiselect,
      fillableIn,
      CONTROL_SEL,
      FILLABLE_SEL
    };
  })();

  // src/autofill/match.js
  var match_exports = {};
  __export(match_exports, {
    DECLINE_OPTION_MARKERS: () => DECLINE_OPTION_MARKERS,
    DOCUMENT_FIELD_MARKERS: () => DOCUMENT_FIELD_MARKERS,
    EEO_FIELD_MARKERS: () => EEO_FIELD_MARKERS,
    EEO_GROUPS: () => EEO_GROUPS,
    FIELD_SYNONYMS: () => FIELD_SYNONYMS,
    LABEL_STOPWORDS: () => LABEL_STOPWORDS,
    OPTION_MATCH_THRESHOLD: () => OPTION_MATCH_THRESHOLD,
    READ_FIRST_KEYS: () => READ_FIRST_KEYS,
    SENSITIVE_PATTERNS: () => SENSITIVE_PATTERNS,
    STORABLE_SENSITIVE: () => STORABLE_SENSITIVE,
    bestOptionMatch: () => bestOptionMatch,
    classifySensitive: () => classifySensitive,
    commitMatches: () => commitMatches,
    distinctive: () => distinctive,
    documentSlotFor: () => documentSlotFor,
    eeoGroup: () => eeoGroup,
    eeoOptionAllowed: () => eeoOptionAllowed,
    eeoShapes: () => eeoShapes,
    findDeclineOption: () => findDeclineOption,
    formatDateForField: () => formatDateForField,
    hasHonorificOptions: () => hasHonorificOptions,
    isConditionalFollowUp: () => isConditionalFollowUp,
    isMotivationQuestion: () => isMotivationQuestion,
    isNeverFill: () => isNeverFill,
    isPhoneNumberField: () => isPhoneNumberField,
    isPlaceholderOption: () => isPlaceholderOption,
    isoMonth: () => isoMonth,
    isoYear: () => isoYear,
    labelsMatch: () => labelsMatch,
    looksLikeDecline: () => looksLikeDecline,
    looksLikeEeoField: () => looksLikeEeoField,
    looksLikeOpaqueId: () => looksLikeOpaqueId,
    looksSecret: () => looksSecret,
    matchFieldKey: () => matchFieldKey,
    matchSensitiveKey: () => matchSensitiveKey,
    namesPhone: () => namesPhone,
    normalizeOptionText: () => normalizeOptionText,
    parseLooseDate: () => parseLooseDate,
    phoneFits: () => phoneFits,
    questionSignature: () => questionSignature,
    similarity: () => similarity,
    splitPhone: () => splitPhone,
    stripRegionSuffix: () => stripRegionSuffix,
    wantsNationalNumber: () => wantsNationalNumber,
    withoutEmployer: () => withoutEmployer
  });
  function questionSignature(text) {
    let s = String(text == null ? "" : text).toLowerCase().trim();
    s = s.replace(/[^a-z0-9\s]/g, " ");
    return s.replace(/\s+/g, " ").trim().slice(0, 160);
  }
  function normalizeOptionText(text) {
    let s = String(text == null ? "" : text).toLowerCase().trim();
    s = s.replace(/[^a-z0-9\s]/g, " ");
    return s.replace(/\s+/g, " ").trim();
  }
  var OPTION_MATCH_THRESHOLD = 0.55;
  function stripRegionSuffix(label) {
    let s = String(label == null ? "" : label).trim();
    for (let i = 0; i < 3; i++) {
      const m = s.match(/^(.*\S)\s*\(([^()]*)\)\s*$/);
      if (!m || /hispanic|latin|not\b|non\b|only|alone|origin|\d/i.test(m[2])) break;
      s = m[1].trim();
    }
    return s;
  }
  var PLACEHOLDER_OPTION_RE = /^(select|choose|please select)\b.*\.{0,3}$|^--+$|^no selection$/i;
  function isPlaceholderOption(label) {
    return PLACEHOLDER_OPTION_RE.test(String(label == null ? "" : label).trim());
  }
  function commitMatches(wanted, shown) {
    const want = new Set(normalizeOptionText(wanted).split(" ").filter(Boolean));
    const got = new Set(normalizeOptionText(shown).split(" ").filter(Boolean));
    if (!want.size) return true;
    if (!got.size) return false;
    return isSubset(want, got) || isSubset(got, want);
  }
  function isSubset(small, large) {
    for (const t of small) if (!large.has(t)) return false;
    return true;
  }
  function similarity(a, b) {
    const s = String(a == null ? "" : a), t = String(b == null ? "" : b);
    if (!s.length && !t.length) return 1;
    if (!s.length || !t.length) return 0;
    return 2 * matchingBlockTotal(s, t) / (s.length + t.length);
  }
  function matchingBlockTotal(a, b) {
    const b2j = /* @__PURE__ */ new Map();
    for (let j = 0; j < b.length; j++) {
      const arr = b2j.get(b[j]);
      if (arr) arr.push(j);
      else b2j.set(b[j], [j]);
    }
    const findLongest = (alo, ahi, blo, bhi) => {
      let besti = alo, bestj = blo, bestsize = 0;
      let j2len = /* @__PURE__ */ new Map();
      for (let i = alo; i < ahi; i++) {
        const next = /* @__PURE__ */ new Map();
        const indices = b2j.get(a[i]);
        if (indices) {
          for (let x = 0; x < indices.length; x++) {
            const j = indices[x];
            if (j < blo) continue;
            if (j >= bhi) break;
            const k = (j2len.get(j - 1) || 0) + 1;
            next.set(j, k);
            if (k > bestsize) {
              besti = i - k + 1;
              bestj = j - k + 1;
              bestsize = k;
            }
          }
        }
        j2len = next;
      }
      return [besti, bestj, bestsize];
    };
    let total = 0;
    const queue = [[0, a.length, 0, b.length]];
    while (queue.length) {
      const [alo, ahi, blo, bhi] = queue.pop();
      const [i, j, k] = findLongest(alo, ahi, blo, bhi);
      if (!k) continue;
      total += k;
      if (alo < i && blo < j) queue.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
    }
    return total;
  }
  var DECLINE_OPTION_MARKERS = [
    "decline",
    "prefer not",
    "rather not",
    "not disclose",
    "not wish to",
    "don't wish to",
    "not want to",
    "don't want to",
    "not to answer"
  ];
  function looksLikeDecline(text) {
    const lowered = String(text == null ? "" : text).toLowerCase();
    return DECLINE_OPTION_MARKERS.some((m) => lowered.includes(m));
  }
  function findDeclineOption(options) {
    for (const opt of options || []) {
      if (looksLikeDecline(optLabel(opt))) return opt;
    }
    return null;
  }
  function optLabel(opt) {
    if (opt == null) return "";
    return typeof opt === "string" ? opt : String(opt.label == null ? "" : opt.label);
  }
  var CONTAINMENT_MIN_COVERAGE = 0.5;
  function tokenSet(text) {
    return new Set(String(text || "").split(" ").filter(Boolean));
  }
  function containmentScore(normValue, normLabel) {
    const want = tokenSet(normValue);
    const got = tokenSet(normLabel);
    if (!want.size || !got.size) return 0;
    if (isSubset(got, want)) return 0.75;
    if (isSubset(want, got)) {
      return want.size / got.size >= CONTAINMENT_MIN_COVERAGE ? 0.75 : 0;
    }
    return 0;
  }
  function bestOptionMatch(value, options) {
    const normValue = normalizeOptionText(value);
    const list = options || [];
    if (!normValue || !list.length) return null;
    for (const opt of list) {
      if (normalizeOptionText(optLabel(opt)) === normValue) return opt;
    }
    let best = null, bestScore = 0;
    for (const opt of list) {
      const normLabel = normalizeOptionText(optLabel(opt));
      if (!normLabel) continue;
      let score2 = Math.max(
        similarity(normValue, normLabel),
        containmentScore(normValue, normLabel)
      );
      if (score2 > bestScore) {
        best = opt;
        bestScore = score2;
      }
    }
    return bestScore >= OPTION_MATCH_THRESHOLD ? best : null;
  }
  var LABEL_STOPWORDS = new Set(`
a an and any are as at be by can do does for from have has how i if in is it
me my no not of on or please provide select that the their this to us was we
what when where which who will with would you your now future
`.trim().split(/\s+/));
  function distinctive(label) {
    return new Set(
      questionSignature(label).split(" ").filter((t) => t && !LABEL_STOPWORDS.has(t))
    );
  }
  function labelsMatch(a, b) {
    const na = questionSignature(a), nb = questionSignature(b);
    if (!na || !nb) return false;
    if (na === nb) return true;
    const da = distinctive(a), db = distinctive(b);
    if (!da.size || !db.size) return false;
    const [small, large] = da.size <= db.size ? [da, db] : [db, da];
    return small.size >= 2 && isSubset(small, large);
  }
  var DOCUMENT_FIELD_MARKERS = [
    "cover letter",
    "resume",
    "cv",
    "writing sample",
    "attach",
    "upload",
    "document"
  ];
  var DOCUMENT_SLOT_MARKERS = [
    ["cover_letter", ["cover letter", "coverletter"]],
    ["resume", ["resum", "cv", "curriculum"]]
  ];
  function documentSlotFor(label) {
    const lowered = String(label == null ? "" : label).toLowerCase();
    for (const [slot, markers] of DOCUMENT_SLOT_MARKERS) {
      if (markers.some((m) => lowered.includes(m))) return slot;
    }
    return null;
  }
  var SENSITIVE_PATTERNS = [
    // category, matcher (against the normalised signature)
    // \bopt\b is OPT, the US work authorisation — NOT the "opt" of "opt in".
    // Without the lookahead, "Do you opt-in to receive WhatsApp messages?"
    // classified as an immigration question, so a marketing checkbox was locked
    // behind the sponsorship tier and reported as "add your sponsorship answer
    // to your profile".
    ["sponsorship", /\bsponsor\w*|\bvisa\b|\bh1b\b|\bh 1b\b|\bwork permit\b|\bimmigration status\b|\bopt\b(?!\s+(in|out)\b)|\bcpt\b/],
    ["work_authorization", new RegExp([
      /\bright to work\b/.source,
      // standalone, UK phrasing
      /\bwork (authori\w*|eligib\w*|status)\b/.source,
      // "work authorization"
      /\bemployment eligib\w*/.source,
      /\b(authori[sz]\w*|eligib\w*) to (work|be employed)\b/.source,
      // The general shape: an eligibility word somewhere before a work word.
      /\b(authori[sz]\w*|eligib\w*|legal\w*)\b[\s\S]*\b(work|employ\w*)\b/.source
    ].join("|"))],
    ["citizenship", /\bcitizen\w*|\bnationality\b|\bpermanent resident\b|\bgreen card\b|\bpassports?\b/],
    // Date and place of birth: the profile's own answer or nothing — never the
    // model, which answered PwC's "Country / Territory of Birth" from a
    // nationality. After citizenship, so "citizen by birth" stays citizenship.
    // "year of birth" too (ExxonMobil, Oct 2026): unflagged, it went to the
    // model, which is never shown the date of birth.
    ["birth", /\b(date|country|territory|city|town|place|region|state|province|year) of birth\b|\bbirth ?(date|day|place|country|city|year)\b|\bdob\b|\bborn\b/],
    ["clearance", /\bsecurity clearance\b|\bclearance level\b|\bpolygraph\b/],
    ["criminal", /\b(convict\w*|criminal|felony|misdemeanor|background check)\b/],
    // Medical history — "Have you ever been treated for drug and/or alcohol
    // abuse?" (ExxonMobil). Answered by the standing-No rule; a wording it
    // misses is the person's, never the model's.
    ["health", /\b(drug|alcohol|substance)\w*\b[\s\S]*\b(abuse|misuse|treat\w*|rehab\w*|dependen\w*|addict\w*)\b/],
    // Anti-bribery declarations: "Are you (or have you been within the last 12
    // months) a Government Official?", "Are any of your immediate family members
    // Government Officials?" (Walmart, Oct 2026). Answered from the profile's two
    // answers only (governmentOfficialAnswer in plan.js). Ahead of
    // 'government_employment': their definitions say "employee of any government
    // agency", and "Are you a government official?" has no employment word at all —
    // it was not sensitive, and went to the model.
    ["government_official", /\b(government|public|foreign) officials?\b|\bofficials? (or employees? )?of (a|an|any|the) (government|public|foreign)\b|\bpolitically exposed\b/],
    // Employment by a government, the military, a state-owned enterprise
    // (Snowflake: "Have you ever been directly employed by (1) any government or
    // military entity, state-owned enterprise…"). An employment-history question,
    // not military SERVICE — read as the veteran question it had no profile
    // answer and could not be saved. Needs BOTH an employment word and a
    // government word, and sits ahead of 'demographic' so "served in the
    // military" stays a veteran question.
    ["government_employment", /\b(employ\w*|worked for|working for)\b[\s\S]*\b(government|military|state owned|publicly funded|public sector|civil service)\b|\b(government|military|state owned|public sector)\b[\s\S]*\bemploy\w*/],
    // Not "rate" or "pay" with present / last / previous: "Please rate your last project".
    ["salary", /\b(salary|compensation|pay|wage|rate|ctc)\b[\s\S]*\b(expect\w*|desir\w*|requir\w*|range|current|minimum)\b|\b(expect\w*|desir\w*|current|minimum)\b[\s\S]*\b(salary|compensation|pay|wage|rate|ctc)\b|\b(present|last|previous|existing)\b[\s\S]*\b(salary|compensation|wages?|ctc)\b|\b(salary|compensation|wages?|ctc)\b[\s\S]*\b(present|last|previous|existing)\b/],
    // The EEO block. browser.py _EEO_FIELD_MARKERS, as alternations.
    // "sex" too: "What is your sex?" was no EEO question without it, and went to
    // the model (Oct 2026). \bsex\b, so "sexual" is not it.
    // "How do you identify?": Capgemini's gender question, with no gender word.
    ["demographic", /\bgender\b|\bsex\b|\bhow do you identify\b|\brac(e|ial)\b|\bethnic\w*|\bveteran\b|\bmilitary\b|\bdisab\w*|\bpronoun\w*/],
    // Military service asked without the word "military": Oracle's India form
    // asks "Have you served in any of the below India Uniformed forces?" and the
    // model answered it.
    ["demographic", /\b(armed|uniformed|defen[cs]e) forces?\b|\bparamilitary\b/],
    // Neurodivergence is disability data (DoorDash's survey, Oct 2026) — it went
    // to the model without this.
    ["demographic", /\bhispanic\b|\blatino\b|\blgbtq?\b|\bsexual orientation\b|\btransgender\b|\bneuro\s?diver\w*/]
  ];
  var STORABLE_SENSITIVE = /* @__PURE__ */ new Set([
    "clearance",
    "criminal",
    "citizenship",
    "government_employment",
    "birth",
    "government_official",
    "demographic"
  ]);
  var EEO_FIELD_MARKERS = [
    "gender",
    "race",
    "ethnic",
    "veteran",
    "military",
    "disab",
    "pronoun",
    "hispanic",
    "latino"
  ];
  function looksLikeEeoField(label) {
    const lowered = String(label == null ? "" : label).toLowerCase();
    return EEO_FIELD_MARKERS.some((m) => lowered.includes(m));
  }
  var EMPLOYER_SUFFIX_RE = /[\s,]+(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|plc)\.?$/i;
  var VISA_WORDING_BEFORE_RE = /\b(work|h-?1b|student|employment|immigration|immigrant|nonimmigrant|tourist|business|dependent|valid|current|sponsored|a|an|your|any|which|what|l-?1|o-?1|tn|e-?3|f-?1|j-?1|opt)\s*$/i;
  var VISA_WORDING_AFTER_RE = /^\s*(sponsor\w*|status|type|holder|category|categories|transfer|requirement|support|application|petition|stamp|expir\w*)/i;
  function withoutEmployer(label, employer) {
    const text = String(label == null ? "" : label);
    let name = String(employer || "").trim();
    while (EMPLOYER_SUFFIX_RE.test(name)) name = name.replace(EMPLOYER_SUFFIX_RE, "").trim();
    if (!name || !classifySensitive(name)) return text;
    const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
    return text.replace(re, (m, at) => {
      if (!/^[A-Z]/.test(m)) return m;
      if (VISA_WORDING_BEFORE_RE.test(text.slice(0, at))) return m;
      if (VISA_WORDING_AFTER_RE.test(text.slice(at + m.length))) return m;
      return "the company";
    });
  }
  function classifySensitive(label, employer) {
    const sig = questionSignature(employer ? withoutEmployer(label, employer) : label);
    if (!sig) return null;
    for (const [category, re] of SENSITIVE_PATTERNS) {
      if (re.test(sig)) return category;
    }
    return null;
  }
  var NEVER_FILL_PATTERNS = [
    /\bssn\b|\bsocial security\b|\bnational insurance\b|\btax id\b|\bpan (card|number)\b|\baadhaar\b/,
    /\biban\b|\bswift\b|\bsort code\b|\bcvv\b|\bcredit card\b|\bcard number\b/,
    /\b(bank|routing|account) (number|no|details)\b/,
    /\bpassword\b|\bpasscode\b|\bone time (code|password)\b|\botp\b/
    // Date of birth is no longer here: it is the 'birth' sensitive category,
    // filled from the profile's own answer only.
  ];
  function looksLikeOpaqueId(label) {
    if (/^\s*(this (information|field|question) is required|(this )?(field )?is required|required|please (select|choose|make a selection|answer)(\s+(one|an?\s+(option|value|answer|response|item)|this (question|field)))?(\s+(from (the|this|a) (list|dropdown|options)|below))?|select (one|an option)|choose one)\s*[.*!]*\s*$/i.test(String(label || ""))) return true;
    const t = String(label || "").replace(/\*+\s*$/, "").trim();
    if (t.length < 12 || /\s/.test(t) || !/^[\w.:[\]-]+$/.test(t)) return false;
    const hex = t.match(/[0-9a-f]{10,}/ig) || [];
    return hex.some((run) => (run.match(/\d/g) || []).length >= 3) || /\d{8,}/.test(t);
  }
  function isNeverFill(label) {
    const sig = questionSignature(label);
    return NEVER_FILL_PATTERNS.some((re) => re.test(sig));
  }
  var SECRET_VALUE_PATTERNS = [
    /^\d{3}-?\d{2}-?\d{4}$/,
    // US SSN
    /^(?:\d[ -]*?){13,19}$/,
    // card-shaped
    /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/i
    // IBAN
  ];
  function looksSecret(value) {
    const v = String(value == null ? "" : value).trim();
    if (!v) return false;
    return SECRET_VALUE_PATTERNS.some((re) => re.test(v));
  }
  function splitPhone(phone) {
    const raw = String(phone == null ? "" : phone).trim();
    const out = { dialCode: "", national: raw, e164: raw };
    if (!raw.startsWith("+")) return out;
    const digits = raw.slice(1).replace(/\D/g, "");
    if (!digits) return out;
    const KNOWN = [
      "1",
      "7",
      "20",
      "27",
      "30",
      "31",
      "32",
      "33",
      "34",
      "36",
      "39",
      "40",
      "41",
      "43",
      "44",
      "45",
      "46",
      "47",
      "48",
      "49",
      "51",
      "52",
      "54",
      "55",
      "56",
      "57",
      "58",
      "60",
      "61",
      "62",
      "63",
      "64",
      "65",
      "66",
      "81",
      "82",
      "84",
      "86",
      "90",
      "91",
      "92",
      "93",
      "94",
      "95",
      "98",
      "211",
      "212",
      "213",
      "234",
      "254",
      "353",
      "358",
      "359",
      "370",
      "371",
      "372",
      "380",
      "420",
      "421",
      "852",
      "880",
      "886",
      "966",
      "971",
      "972",
      "974",
      "977"
    ];
    let dial = "";
    for (const code of KNOWN.slice().sort((a, b) => b.length - a.length)) {
      if (digits.startsWith(code)) {
        dial = code;
        break;
      }
    }
    if (!dial) return out;
    out.dialCode = "+" + dial;
    out.national = digits.slice(dial.length);
    out.e164 = "+" + digits;
    return out;
  }
  var WHOLE_NUMBER_RE = /\b(with|including|incl|include)\b[^.]{0,16}?\b(country|dial(l?ing)?|isd|calling)\s+code\b/i;
  var NATIONAL_ONLY_RE = /\bwithout\b[^.]{0,16}?\b(country|dial(l?ing)?|isd|calling)\s+code\b|\bno\s+(country|isd)\s+code\b|\b(10|ten)[\s-]?digits?\b/i;
  var PHONE_WORDS_RE = /\b(phone|mobile|telephone|whats\s?app)\b|\bwhat'?\s?s\s+app\b/i;
  function isPhoneNumberField(row) {
    if (!row) return false;
    const label = String(row.label || "");
    if (/extension|\bext\b|device|type|code/i.test(label) && !WHOLE_NUMBER_RE.test(label)) return false;
    return row.hints && row.hints.type === "tel" || PHONE_WORDS_RE.test(label);
  }
  function namesPhone(label) {
    return PHONE_WORDS_RE.test(String(label || ""));
  }
  function wantsNationalNumber(row) {
    const hints = row && row.hints || {};
    if (hints.type === "number") return true;
    const text = `${row && row.label || ""} ${hints.placeholder || ""}`;
    if (WHOLE_NUMBER_RE.test(text)) return false;
    return NATIONAL_ONLY_RE.test(text);
  }
  function phoneFits(value, hints) {
    const h = hints || {};
    if (h.maxLength && value.length > h.maxLength) return false;
    if (h.pattern) {
      let re = null;
      for (const flags of ["v", "u", ""]) {
        try {
          re = new RegExp(`^(?:${h.pattern})$`, flags);
          break;
        } catch (e) {
          re = null;
        }
      }
      if (re && !re.test(value)) return false;
    }
    return true;
  }
  var MONTHS = {
    jan: 1,
    january: 1,
    feb: 2,
    february: 2,
    mar: 3,
    march: 3,
    apr: 4,
    april: 4,
    may: 5,
    jun: 6,
    june: 6,
    jul: 7,
    july: 7,
    aug: 8,
    august: 8,
    sep: 9,
    sept: 9,
    september: 9,
    oct: 10,
    october: 10,
    nov: 11,
    november: 11,
    dec: 12,
    december: 12
  };
  function isoMonth(v) {
    const s = String(v || "").trim();
    let m = s.match(/^(\d{1,2})\/(\d{4})$/);
    if (m) return `${m[2]}-${m[1].padStart(2, "0")}-01`;
    m = s.match(/^(\d{4})-(\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, "0")}-01`;
    return "";
  }
  function isoYear(v) {
    const y = (String(v || "").match(/\b(19|20)\d{2}\b/) || [])[0];
    return y ? `${y}-01-01` : "";
  }
  function parseLooseDate(value) {
    const raw = String(value == null ? "" : value).trim();
    if (!raw) return null;
    if (/^(present|current|now|immediately|asap)$/i.test(raw)) return null;
    let m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return ymd(+m[1], +m[2], +m[3]);
    m = raw.match(/^(\d{4})-(\d{1,2})$/);
    if (m) return ymd(+m[1], +m[2], 1);
    m = raw.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);
    if (m) {
      const a = +m[1], bb = +m[2];
      return a > 12 ? ymd(+m[3], bb, a) : ymd(+m[3], a, bb);
    }
    m = raw.match(/^(\d{1,2})[/.](\d{4})$/);
    if (m) return ymd(+m[2], +m[1], 1);
    m = raw.match(/^([A-Za-z]{3,9})\.?,?\s+(\d{4})$/);
    if (m && MONTHS[m[1].toLowerCase()]) return ymd(+m[2], MONTHS[m[1].toLowerCase()], 1);
    m = raw.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
    if (m && MONTHS[m[1].toLowerCase()]) return ymd(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
    m = raw.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/);
    if (m && MONTHS[m[2].toLowerCase()]) return ymd(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
    m = raw.match(/^(\d{4})$/);
    if (m) return ymd(+m[1], 1, 1);
    return null;
  }
  function ymd(y, mo, d) {
    if (!y || y < 1900 || y > 2100) return null;
    if (!mo || mo < 1 || mo > 12) return null;
    if (!d || d < 1 || d > 31) return null;
    return { y, m: mo, d };
  }
  var pad = (n) => String(n).padStart(2, "0");
  function formatDateForField(value, hints) {
    const d = parseLooseDate(value);
    if (!d) return "";
    const h = hints || {};
    const type = String(h.type || "").toLowerCase();
    if (type === "date") return `${d.y}-${pad(d.m)}-${pad(d.d)}`;
    if (type === "month") return `${d.y}-${pad(d.m)}`;
    if (type === "number" || /^\s*yyyy\s*$/i.test(String(h.placeholder || ""))) return String(d.y);
    const hint = `${h.placeholder || ""} ${h.pattern || ""} ${h.format || ""}`.toLowerCase();
    if (/yyyy[-/.]mm[-/.]dd|iso/.test(hint)) return `${d.y}-${pad(d.m)}-${pad(d.d)}`;
    if (/dd[-/.]mm[-/.]yyyy/.test(hint)) return `${pad(d.d)}/${pad(d.m)}/${d.y}`;
    if (/mm[-/.]yyyy/.test(hint)) return `${pad(d.m)}/${d.y}`;
    if (/mm[-/.]dd[-/.]yyyy/.test(hint)) return `${pad(d.m)}/${pad(d.d)}/${d.y}`;
    return `${pad(d.m)}/${pad(d.d)}/${d.y}`;
  }
  var DECLINE_WORDS = /\b(decline|prefer not|don'?t wish|do not wish|not wish to|rather not|choose not)\b/i;
  var EEO_GROUPS = {
    gender: [
      {
        test: /\b(trans(gender)?\s*(woman|female)|trans\s*fem\w*|mtf)\b/i,
        shapes: ["Transgender woman", "Trans woman"]
      },
      {
        test: /\b(trans(gender)?\s*(man|male)|trans\s*masc\w*|ftm)\b/i,
        shapes: ["Transgender man", "Trans man"]
      },
      {
        test: /\b(non[\s-]?binary|genderqueer|gender\s*non[\s-]?conforming|enby)\b/i,
        shapes: ["Non-binary", "Nonbinary", "Non-binary / non-conforming", "Genderqueer"]
      },
      {
        test: /^(?!.*\btrans)(?=.*\b(female|woman|women|girl)\b)/i,
        shapes: ["Female", "Woman", "Cisgender woman", "Cis woman"]
      },
      {
        test: /^(?!.*\btrans)(?=.*\b(male|man|men|boy)\b)/i,
        shapes: ["Male", "Man", "Cisgender man", "Cis man"]
      }
    ],
    veteran_status: [
      // Before the veteran rows: "not a protected veteran" contains "protected veteran".
      {
        test: /\b(never served|not (a |an )?(protected )?veteran|non[\s-]?veteran|no military|have not served|haven'?t served|not served)\b|^\s*no\b/i,
        not: /\bnon[\s-]?protected veteran\b/i,
        shapes: [
          "I am not a protected veteran",
          "I am not a veteran",
          "Not a veteran",
          "I have never served in the military",
          "No"
        ]
      },
      {
        test: /\bnon[\s-]?protected veteran\b|\bveteran,? but not (a )?protected\b/i,
        // One-way: on a form that only asks protected-or-not, "not a protected
        // veteran" is true of them. "Never served" is not, so no group-level merge.
        widensTo: /^\s*(i am )?not a protected veteran\s*$/i,
        shapes: [
          "I identify as a non-protected veteran",
          "Non-protected veteran",
          "I am not a protected veteran"
        ]
      },
      {
        test: /\b(protected veteran|disabled veteran|recently separated|armed forces service medal)\b/i,
        shapes: [
          "I identify as one or more of the classifications of protected veteran",
          "I identify as a protected veteran",
          "Protected veteran"
        ]
      },
      { test: /\b(active duty)\b/i, shapes: ["I am on active duty", "Active duty"] },
      {
        test: /\b(national guard|reserves?)\b/i,
        shapes: ["I am part of the national guard or on reserve", "National Guard or Reserve"]
      }
    ],
    disability_status: [
      {
        test: /\b(no disability|not disabled|(don'?t|do not) have a disability|without a disability)\b|^\s*no\b/i,
        shapes: [
          "No, I don't have a disability",
          "No, I do not have a disability",
          "No, I don't have a disability and have not had one in the past",
          "No disability",
          "No"
        ]
      },
      {
        test: /\b(have (had )?a disability|disabled|with a disability)\b|^\s*yes\b/i,
        not: /\b(don'?t|do not|not) (have|had)\b|\bnot disabled\b/i,
        shapes: [
          "Yes, I have a disability (or previously had a disability)",
          "Yes, I have a disability",
          "Yes"
        ]
      }
    ],
    // No profile field: read off the LGBTQ+ answer "No" (plan.js), so the only
    // group ever asked for is heterosexual / straight.
    sexual_orientation: [
      {
        test: /\b(hetero\w*|straight)\b/i,
        not: /\bnot\b/i,
        shapes: [
          "Heterosexual/Straight",
          "Heterosexual / Straight",
          "Heterosexual or Straight",
          "Straight/Heterosexual",
          "Heterosexual",
          "Straight"
        ]
      }
    ]
  };
  function eeoOptionAllowed(key, want, option) {
    if (want < 0) return true;
    if (eeoGroup(key, option) === want) return true;
    const g = (EEO_GROUPS[key] || [])[want];
    return !!(g && g.widensTo && g.widensTo.test(String(option || "")));
  }
  function eeoGroup(key, text) {
    const t = String(text || "");
    if (!t || DECLINE_WORDS.test(t)) return -1;
    return (EEO_GROUPS[key] || []).findIndex((g) => g.test.test(t) && !(g.not && g.not.test(t)));
  }
  function eeoShapes(key, text) {
    const i = eeoGroup(key, text);
    return i < 0 ? [] : EEO_GROUPS[key][i].shapes;
  }
  var MOTIVATION_RE = [
    /\bwhy\b[^?]{0,60}\b(join|work|interested|interest|apply|applying|want|us|role|position|company|team|opportunity|here)\b/i,
    /^\s*why\s+[^\s?][^?]{0,40}\?\s*\*?\s*$/i,
    // "Why Anthropic?" / "Why Robinhood?*"
    /\bwhat (excites|interests|draws|attracts|motivates) you\b/i,
    /\bwhat about (this|the) (role|position|company|team|job)\b/i,
    /\bmotivat(ion|es|ed)\b/i,
    /\bcover letter\b/i,
    /\btell us (about yourself|why)\b/i
  ];
  var CHOICE_KINDS = /* @__PURE__ */ new Set(["select", "combobox", "radio", "checkbox", "file", "date-parts"]);
  function isMotivationQuestion(label, kind) {
    if (kind && CHOICE_KINDS.has(kind)) return false;
    const text = String(label || "");
    return MOTIVATION_RE.some((re) => re.test(text));
  }
  function isConditionalFollowUp(label) {
    const text = String(label || "").replace(/[“”"']/g, "");
    return /^\s*(if|where) (you (answered|selected|chose|checked|said)|yes|so|applicable|the answer)\b/i.test(text) || /\bif you answered yes\b/i.test(text) || /^\s*(please )?(explain|elaborate|specify|provide details)\b[^.?]{0,40}\bif (yes|so|applicable)\b/i.test(text);
  }
  var READ_FIRST_KEYS = /* @__PURE__ */ new Set([
    "gender",
    "race_ethnicity",
    "veteran_status",
    "disability_status",
    "gender_pronouns",
    "lgbtq_identity",
    "citizenship_status",
    "sexual_orientation"
  ]);
  var NAME_FIELD_WORDS = [
    "name",
    "current",
    "currently",
    "most",
    "recent",
    "present",
    "latest",
    "last",
    "previous",
    "enter",
    "if",
    "any",
    "applicable",
    "who"
  ];
  var FIELD_SYNONYMS = [
    // identity
    { key: "first_name", labels: ["first name", "given name", "forename", "legal first name"] },
    { key: "middle_name", labels: ["middle name", "middle names", "middle initial", "legal middle name"] },
    { key: "last_name", labels: ["last name", "surname", "family name", "legal last name"] },
    { key: "full_name", labels: ["full name", "your name", "name", "legal name", "candidate name"] },
    { key: "preferred_name", labels: ["preferred name", "nickname", "preferred first name"] },
    // Mr. / Ms. / Dr. A bare "Title" also means job title, so plan.js fills this
    // only into a field whose options are honorifics (hasHonorificOptions).
    { key: "name_title", labels: ["title", "salutation", "name prefix", "honorific", "prefix"] },
    { key: "email", labels: ["email", "email address", "e mail", "contact email"] },
    // A WhatsApp number is the person's phone number (shaped for its box by
    // shapePhone: a number-only box gets it without the dial code).
    { key: "phone", labels: [
      "phone",
      "phone number",
      "mobile",
      "mobile number",
      "telephone",
      "contact number",
      "cell",
      "whatsapp number",
      "whatsapp mobile number",
      "whatsapp contact number",
      "whatsapp phone number",
      "whats app number",
      "what s app number"
    ] },
    // location
    { key: "location", labels: ["location", "current location", "where are you based", "where do you live"] },
    // Where the person would like to WORK (Oracle: "Select up to 3 work
    // locations"). Not where they live, and no profile value answers it — listed
    // so "Preferred Location" stops matching the home location above through the
    // "preferred" qualifier. plan.js leaves it to the person.
    { key: "preferred_work_location", labels: ["preferred location", "preferred locations", "preferred work location", "preferred work locations", "location preference", "desired location", "desired work location"] },
    // Line 1 / line 2 are their own keys. "address line 1" used to map to the
    // whole-address key, which held city+state+country — so a street box got a
    // place name.
    { key: "address_line1", labels: ["address line 1", "address line1", "address 1", "street address", "street", "street line 1"] },
    { key: "address_line2", labels: ["address line 2", "address line2", "address 2", "apartment", "suite", "street line 2"] },
    { key: "address", labels: ["address", "mailing address", "full address", "residential address", "postal address"] },
    { key: "address_city", labels: ["city", "town", "current city", "city of residence"] },
    { key: "address_state", labels: ["state", "province", "region", "state province"] },
    // The phone's dial code, asked on its own ("Country code" beside the number
    // on Oracle, "Country Phone Code" on Workday). Answered from the stored phone
    // number — before this it matched nothing, went to the model, and Oracle's
    // picker was left empty, so the form rejected the number beside it.
    // Never "Phone — … your phone number including country code": that is the
    // whole number (notRe; see WHOLE_NUMBER_RE).
    { key: "phone_country_code", notRe: /\b(with|including|incl|include)\b.*\bcode\b/, labels: ["country code", "phone country code", "country phone code", "dial code", "dialing code", "calling code", "country calling code", "phone code"] },
    // "Country of Application": the country of residence (the person's choice, Oct 2026).
    { key: "address_country", labels: ["country", "country of residence", "country of application"] },
    { key: "postal_code", labels: ["zip", "zip code", "postal code", "postcode", "pin code"] },
    // links
    { key: "linkedin_url", labels: ["linkedin", "linkedin profile", "linkedin url"] },
    { key: "github_url", labels: ["github", "github profile", "github url"] },
    { key: "portfolio_or_website", labels: ["portfolio", "website", "personal website", "portfolio url", "personal site", "web site"] },
    // experience
    // Name fields: matched only when the label asks for the name itself — its
    // other words must be in `only`. "How much notice must you provide your
    // current employer before leaving?" holds "current employer", and the
    // employer's name was written into a notice-period box; "Why are you leaving
    // your current employer?" and "How long have you been in your current role?"
    // were the same mistake waiting to happen.
    {
      key: "current_job_title",
      labels: [
        "current title",
        "current job title",
        "current role",
        "job title",
        "most recent title",
        "occupation",
        "professional title",
        "current designation",
        "designation",
        "current position"
      ],
      only: NAME_FIELD_WORDS.concat(["job", "title", "role", "position", "designation", "occupation", "company", "employer", "professional", "your"])
    },
    {
      key: "current_company",
      labels: ["current company", "current employer", "most recent company", "most recent employer", "company name", "employer"],
      only: NAME_FIELD_WORDS.concat(["company", "employer", "organization", "organisation", "business"])
    },
    { key: "years_of_experience", labels: ["years of experience", "total experience", "years experience", "how many years of experience", "relevant experience years"] },
    // "Type to Add Skills": Workday's skills prompt (NVIDIA). The bare "skills"
    // is one word and may only absorb one extra; this label has two.
    { key: "top_skills", labels: ["skills", "key skills", "technical skills", "core skills", "add skills", "type to add skills"] },
    // education
    { key: "university", labels: ["university", "college", "school", "institution", "school name", "university name", "alma mater"] },
    { key: "degree", labels: ["degree", "degree type", "highest degree", "qualification", "level of education"] },
    { key: "major", labels: ["major", "field of study", "discipline", "specialization", "course of study", "branch"] },
    { key: "graduation_date", labels: ["graduation date", "graduation year", "year of graduation", "expected graduation", "end date of education", "completion date"] },
    { key: "gpa", labels: ["gpa", "cgpa", "grade point average", "percentage marks", "academic score"] },
    // logistics
    { key: "notice_period", labels: ["notice period", "how much notice", "notice"] },
    {
      key: "available_start_date",
      labels: [
        "start date",
        "available start date",
        "when can you start",
        "earliest start date",
        "availability date",
        // ExxonMobil (Oct 2026): "When are you available to start working?",
        // "…when is the earliest you will be able to start employment?"
        "available to start",
        "earliest start"
      ],
      // Never a year or month alone: "Start date year" is Greenhouse's Education
      // start year, which "start date" claimed (Databricks, Dec 2026).
      not: ["year", "month"]
    },
    { key: "willing_to_relocate", labels: ["relocate", "willing to relocate", "open to relocation"] },
    { key: "remote_work_preference", labels: ["remote preference", "work preference", "work arrangement", "onsite or remote", "hybrid preference"] },
    { key: "how_did_you_hear_about_us", labels: ["how did you hear", "how did you find", "referral source", "where did you hear about us", "source"] },
    // narrative
    { key: "why_do_you_want_this_role", labels: ["why this role", "why do you want to work here", "why are you interested", "why us", "why this company", "motivation"] },
    // Not "additional information" / "anything else": those are mostly follow-ups
    // ("If you answered Yes, please provide additional information") and got the
    // stored motivation sentence pasted into them.
    { key: "cover_letter", labels: ["cover letter", "tell us about yourself", "introduce yourself"] },
    // sensitive — stored answers only, never inferred
    { key: "authorized_to_work_in_country", sensitive: true, labels: ["authorized to work", "legally authorized to work", "work authorization", "eligible to work", "employment eligibility", "right to work"] },
    { key: "requires_visa_sponsorship", sensitive: true, labels: ["require sponsorship", "need sponsorship", "visa sponsorship", "require visa", "sponsorship now or in the future", "sponsor work permit", "sponsor work visa", "sponsor employment visa"] },
    { key: "visa_status", sensitive: true, labels: ["visa status", "immigration status", "work permit status", "current visa"] },
    // Sensitive on purpose. Nationality sits beside the right-to-work questions,
    // and a guess from a dial code or an address would be an immigration-adjacent
    // declaration the person never made.
    // The US status question (citizen / permanent resident / refugee / …), not a
    // country. Matched before 'nationality' because exact signatures win first.
    { key: "citizenship_status", sensitive: true, labels: ["citizenship status", "citizen status", "us citizenship status", "citizenship immigration status"] },
    { key: "nationality", sensitive: true, labels: ["nationality", "citizenship", "country of citizenship", "nationality or citizenship", "what is your nationality", "indicate your nationality"] },
    // Birth details: the profile's own answers, never the model's.
    { key: "date_of_birth", sensitive: true, labels: ["date of birth", "birth date", "birthdate", "dob", "birthday"] },
    { key: "country_of_birth", sensitive: true, labels: ["country of birth", "country territory of birth", "birth country", "country where you were born"] },
    { key: "city_of_birth", sensitive: true, labels: ["city of birth", "place of birth", "birth city", "town of birth", "birthplace"] },
    { key: "expected_salary", sensitive: true, labels: ["expected salary", "salary expectation", "desired salary", "compensation expectation", "expected ctc", "desired compensation"] },
    // What the person earns now — the profile's own answer, never the expected one.
    { key: "current_salary", sensitive: true, labels: ["current salary", "current ctc", "present salary", "present ctc", "current compensation", "current annual salary", "current base salary", "last drawn salary", "existing ctc"] },
    { key: "gender", sensitive: true, labels: ["gender", "gender identity", "gender do you identify as", "gender you identify with", "gender identify", "sex"] },
    // "identify your race": the bare 'race' is one word, and one-word synonyms
    // absorb only one extra word — Greenhouse's "Please identify your race" has two.
    { key: "race_ethnicity", sensitive: true, labels: ["race", "ethnicity", "race ethnicity", "racial identity", "hispanic or latino", "identify your race", "identify your ethnicity"] },
    // "Have you ever served or are you currently serving in the United States
    // military?" — the same fact as veteran status, asked as a Yes/No.
    { key: "veteran_status", sensitive: true, labels: ["veteran status", "military status", "protected veteran", "military service", "served in the military", "serving in the military", "served military", "serving military", "uniformed forces", "armed forces", "defence forces", "defense forces"] },
    { key: "disability_status", sensitive: true, labels: ["disability status", "disability", "disabled"] },
    { key: "gender_pronouns", sensitive: true, labels: ["pronouns", "preferred pronouns"] },
    { key: "lgbtq_identity", sensitive: true, labels: ["lgbtq", "sexual orientation", "transgender"] }
  ];
  function synonymMatches(syn, label, entry) {
    const ds = distinctive(syn), dl = distinctive(label);
    if (!ds.size || !dl.size) return false;
    if (!isSubset(ds, dl)) return false;
    if (entry && entry.only && [...dl].some((w) => !ds.has(w) && !entry.only.includes(w))) return false;
    if (ds.size === 1) {
      if (dl.size > 2) return false;
      if (dl.size === 2) {
        const [word] = ds;
        const extra = [...dl].find((w) => w !== word);
        const siblings = /* @__PURE__ */ new Set();
        for (const s of entry && entry.labels || []) {
          for (const w of distinctive(s)) siblings.add(w);
        }
        if (!NEUTRAL_QUALIFIERS.has(extra) && !siblings.has(extra)) return false;
      }
    }
    return true;
  }
  var NEUTRAL_QUALIFIERS = /* @__PURE__ */ new Set([
    "current",
    "present",
    "primary",
    "legal",
    "full",
    "official",
    "home",
    "permanent",
    "personal",
    "contact",
    "main",
    "preferred"
  ]);
  var HONORIFIC_RE = /^(mr|mrs|ms|miss|mx|dr|doctor|prof|professor|sir|madam)\.?$/i;
  function hasHonorificOptions(options) {
    const labels = (options || []).map((o) => String(o && (o.label || o.value) || "").trim()).filter((l) => l && !/^(select|choose|none|--)/i.test(l));
    if (labels.length < 2) return false;
    return labels.filter((l) => HONORIFIC_RE.test(l)).length / labels.length >= 0.6;
  }
  var OPTIONALITY_RE = /\(\s*(optional|required)\s*\)|\s+[-–—]?\s*optional\s*$/ig;
  var BRITISH_SPELLINGS = [
    [/\bauthoris(e|ed|es|ing|ation|ations)\b/gi, "authoriz$1"],
    [/\borganis(e|ed|es|ing|ation|ations)\b/gi, "organiz$1"],
    [/\brecognis(e|ed|es|ing)\b/gi, "recogniz$1"],
    [/\bspecialis(e|ed|es|ing|ation|ations)\b/gi, "specializ$1"],
    [/\blabour\b/gi, "labor"],
    [/\bprogramme(s)?\b/gi, "program$1"],
    [/\bcentre(s)?\b/gi, "center$1"],
    [/\blicence(s)?\b/gi, "license$1"]
  ];
  function ruledOut(entry, sig) {
    if (!entry) return false;
    if (entry.notRe && entry.notRe.test(String(sig || ""))) return true;
    if (!entry.not) return false;
    const words = new Set(String(sig || "").split(" "));
    return entry.not.some((w) => words.has(w));
  }
  function matchFieldKey(label, entries) {
    label = String(label || "").replace(OPTIONALITY_RE, " ").trim();
    for (const [re, us] of BRITISH_SPELLINGS) label = label.replace(re, us);
    const sig = questionSignature(label);
    if (!sig) return null;
    const pool = (entries || FIELD_SYNONYMS).filter((e) => !ruledOut(e, sig));
    for (const entry of pool) {
      for (const syn of entry.labels) {
        if (questionSignature(syn) === sig) return entry;
      }
    }
    let best = null, bestWeight = -1;
    for (const entry of pool) {
      for (const syn of entry.labels) {
        if (!synonymMatches(syn, label, entry)) continue;
        const weight = distinctive(syn).size;
        if (weight > bestWeight) {
          best = entry;
          bestWeight = weight;
        }
      }
    }
    return best;
  }
  var SELF_ID_RE = /\b(voluntary\s+)?self[\s-]*identification(\s+of)?\b|\bvoluntary\s+disclosures?(\s+of)?\b/gi;
  var CATEGORY_KEYS = {
    sponsorship: ["requires_visa_sponsorship", "visa_status"],
    work_authorization: ["authorized_to_work_in_country"],
    citizenship: ["citizenship_status", "nationality"],
    birth: ["date_of_birth", "country_of_birth", "city_of_birth"],
    salary: ["expected_salary", "current_salary"],
    demographic: [
      "gender",
      "race_ethnicity",
      "veteran_status",
      "disability_status",
      "gender_pronouns",
      "lgbtq_identity"
    ]
  };
  function matchSensitiveKey(label, category) {
    label = String(label || "").replace(SELF_ID_RE, " ").trim() || label;
    const keys = CATEGORY_KEYS[category];
    if (keys) {
      const own = matchFieldKey(label, FIELD_SYNONYMS.filter((e) => keys.includes(e.key)));
      if (own) return own;
    }
    const any = matchFieldKey(label);
    if (any && any.sensitive) return any;
    if (category === "sponsorship" && /\bsponsor/.test(questionSignature(label))) {
      return FIELD_SYNONYMS.find((e) => e.key === "requires_visa_sponsorship") || null;
    }
    if (category === "work_authorization") {
      return FIELD_SYNONYMS.find((e) => e.key === "authorized_to_work_in_country") || null;
    }
    if (category === "salary") {
      const current2 = /\b(current|present|last|previous|existing)\b/.test(questionSignature(label));
      return FIELD_SYNONYMS.find((e) => e.key === (current2 ? "current_salary" : "expected_salary")) || null;
    }
    if (category === "demographic") {
      const sig = questionSignature(label);
      if (/\bspouses?\b|\bpartners?\b/.test(sig)) return null;
      const keys2 = EEO_SUBJECTS.filter(([, re]) => re.test(sig)).map(([key]) => key);
      if (keys2.length === 1) return FIELD_SYNONYMS.find((e) => e.key === keys2[0]) || null;
    }
    return null;
  }
  var EEO_SUBJECTS = [
    ["disability_status", /\bdisab\w*/],
    ["veteran_status", /\bveteran\w*|\bmilitary\b|\b(armed|uniformed|defen[cs]e) forces?\b|\bparamilitary\b/],
    ["gender_pronouns", /\bpronoun\w*/],
    ["lgbtq_identity", /\blgbtq?\w*|\bsexual orientation\b|\btransgender\b/],
    ["race_ethnicity", /\brac(e|ial)\b|\bethnic\w*|\bhispanic\b|\blatin[oax]\b/],
    ["gender", /\bgender\b|\bsex\b|\bhow do you identify\b/]
  ];

  // src/autofill/timing.js
  var TIMING = {
    // How long to let a framework re-render before reading a field back.
    settleMs: 60,
    // How long to wait for a custom dropdown's menu to appear after opening it.
    optionWaitMs: 600,
    // How long a search-as-you-type list may keep showing "Loading..." before
    // giving up. Ashby's Location searches its server per keystroke; from India
    // that round trip outlasted every wait above, and the field stayed empty.
    remoteSearchMs: 5e3,
    // How long to watch for fields that appear in response to an answer.
    revealWatchMs: 900,
    // ...and, while the page is still changing, how much longer. Oracle loads its
    // Address Line / City / State boxes only after Country is picked, from its
    // server; looking once at 900 ms saw none of them.
    revealQuietMs: 700,
    revealMaxMs: 5e3,
    // How long a picked dropdown option may take to show as committed. Oracle
    // keeps the field flagged invalid for a moment after a correct pick, then
    // redraws it — a single early read called a good pick a failure.
    commitWaitMs: 2e3,
    // How long an upload may take to show as taken. Workday sends the file to its
    // server first and only then shows the filename (clearing the input).
    uploadConfirmMs: 4e3,
    // How long an ATS may take to read an uploaded resume into its form (Oracle's
    // "Import your profile") before filling carries on regardless.
    resumeParseMaxMs: 3e4,
    // How long after an upload to look for the form starting to read it.
    resumeParseStartMs: 300,
    // Oracle's "Import your profile": how long to watch for the reading to START.
    // Its server takes the file first, and only then reads it — about 10 s in all
    // on one Oracle form, where a single look at 300 ms never saw it begin.
    resumeParseDetectMs: 12e3,
    // ...and, once it has read, how long its fields must stand still before the
    // form counts as written.
    resumeParseQuietMs: 1500,
    // Oracle's Education / Experience tiles: how long an entry's form may take
    // to open after Edit, and to close after Save.
    tileOpenMs: 3e3,
    tileSaveMs: 4e3
  };
  var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  var now = () => globalThis.performance && globalThis.performance.now ? globalThis.performance.now() : Date.now();
  function startClock() {
    const start = now();
    const phases = {};
    const fields = [];
    const quietWaits = [];
    const add = (phase, ms) => {
      phases[phase] = (phases[phase] || 0) + ms;
    };
    return {
      add,
      async time(phase, fn) {
        const t = now();
        try {
          return await fn();
        } finally {
          add(phase, now() - t);
        }
      },
      field(info) {
        fields.push(info);
      },
      quiet(res) {
        if (res) quietWaits.push(res);
      },
      summary() {
        const round2 = (ms) => Math.round(ms || 0);
        const out = {};
        for (const k of Object.keys(phases)) out[k] = round2(phases[k]);
        return {
          totalMs: round2(now() - start),
          phases: out,
          quietWaits: quietWaits.map((q) => ({ ms: round2(q.ms), capped: !!q.capped })),
          slowFields: fields.slice().sort((a, b) => b.ms - a.ms).slice(0, 5).map((f) => ({ label: f.label || "", kind: f.kind || "", ms: round2(f.ms), outcome: f.outcome || "" }))
        };
      },
      now
    };
  }

  // src/autofill/discover.js
  var probe = () => globalThis.__tcvFieldProbe;
  function isCalendarInput(el) {
    return !!(el && el.classList && el.classList.contains("hasDatepicker"));
  }
  function isVisible(el) {
    if (!el) return false;
    const p = probe();
    const node = p && p.fieldWrapper(el) || el;
    if (el.disabled === true) return false;
    if (el.readOnly === true && (el.tagName || "").toLowerCase() !== "select" && !isCalendarInput(el)) return false;
    const type = el.getAttribute && (el.getAttribute("type") || "").toLowerCase() || "";
    if (type === "hidden") return false;
    if (type === "file") return !inAriaHidden(node);
    if (inAriaHidden(node)) return false;
    if (hiddenByStyle(node)) return false;
    if (typeof node.getBoundingClientRect === "function") {
      const r = node.getBoundingClientRect();
      const measured = r && (r.width || r.height || r.top || r.left);
      if (measured && r.width < 2 && r.height < 2) return false;
    }
    return true;
  }
  function isChosenValue(node) {
    try {
      return !!(node && node.closest && node.closest('[data-automation-id="selectedItem"], [data-automation-id="selectedItemList"], .Select-value'));
    } catch (e) {
      return false;
    }
  }
  function isListboxCompanion(el) {
    if (!el || (el.tagName || "").toLowerCase() !== "input") return false;
    const type = String(el.getAttribute("type") || "text").toLowerCase();
    if (type !== "text" && type !== "") return false;
    const unreachable = !isNodeVisible(el) || el.getAttribute("tabindex") === "-1" || el.getAttribute("aria-hidden") === "true";
    if (!unreachable) return false;
    let n = el.parentElement;
    for (let depth = 0; n && depth < 3; depth++, n = n.parentElement) {
      let buttons = [];
      try {
        buttons = n.querySelectorAll('button[aria-haspopup="listbox"]');
      } catch (e) {
        return false;
      }
      if (buttons.length === 1) return true;
      if (buttons.length > 1) return false;
    }
    return false;
  }
  function isNodeVisible(node) {
    if (!node) return false;
    if (inAriaHidden(node)) return false;
    return isNodeDrawn(node);
  }
  function isNodeDrawn(node) {
    if (!node) return false;
    if (hiddenByStyle(node)) return false;
    if (typeof node.getBoundingClientRect === "function") {
      const r = node.getBoundingClientRect();
      const measured = r && (r.width || r.height || r.top || r.left);
      if (measured && r.width < 2 && r.height < 2) return false;
    }
    return true;
  }
  function hiddenReason(node) {
    if (!node) return "gone";
    if (hiddenByStyle(node)) return "style";
    if (inAriaHidden(node)) return "aria-hidden";
    return isNodeDrawn(node) ? "" : "size";
  }
  function hiddenByStyle(node) {
    const win = node.ownerDocument && node.ownerDocument.defaultView;
    if (!win || typeof win.getComputedStyle !== "function") return false;
    let n = node, depth = 0;
    while (n && n.nodeType === 1 && depth < 25) {
      let cs = null;
      try {
        cs = win.getComputedStyle(n);
      } catch (e) {
        cs = null;
      }
      if (cs) {
        if (cs.display === "none") return true;
        if (cs.visibility === "hidden" || cs.visibility === "collapse") return true;
        if (cs.opacity !== "" && cs.opacity != null && parseFloat(cs.opacity) === 0) return true;
      }
      n = parentAcross(n);
      depth++;
    }
    return false;
  }
  function inAriaHidden(node) {
    let n = node, depth = 0;
    while (n && n.nodeType === 1 && depth < 25) {
      if (n.getAttribute && n.getAttribute("aria-hidden") === "true") return true;
      if (n.hidden === true) return true;
      n = parentAcross(n);
      depth++;
    }
    return false;
  }
  function parentAcross(n) {
    if (n.parentElement) return n.parentElement;
    const root = n.parentNode;
    return root && root.nodeType === 11 && root.host ? root.host : null;
  }
  var CHOICE_SEL = 'button:not([type="submit"]), [role="radio"]:not(input), [role="button"][aria-pressed]';
  var NAV_TEXT = /^(back|next|previous|prev|continue|submit|save|cancel|close|add|remove|delete|edit|upload|browse|attach|apply|search|sign in|log in|\d+|[<>‹›«»←→]+)$/i;
  function choiceText(el) {
    return (el.textContent || "").replace(/\s+/g, " ").trim();
  }
  function isChoiceMirror(el) {
    if (!el || (el.tagName || "").toLowerCase() !== "input") return false;
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (type !== "checkbox" && type !== "radio") return false;
    if (el.getAttribute("tabindex") !== "-1") return false;
    if (el.closest && el.closest("label")) return false;
    const id = el.getAttribute("id");
    if (id && el.ownerDocument && Array.from(el.ownerDocument.querySelectorAll("label[for]")).some((l) => l.getAttribute("for") === id)) return false;
    const parent = el.parentElement;
    if (!parent) return false;
    const buttons = Array.from(parent.children).filter((c) => c.matches && c.matches(CHOICE_SEL));
    return buttons.length >= 2;
  }
  function mirrorLabel(group) {
    const mirror = Array.from(group.querySelectorAll("input")).find(isChoiceMirror);
    const key = mirror && (mirror.getAttribute("id") || mirror.getAttribute("name"));
    if (!key) return null;
    return Array.from(group.ownerDocument.querySelectorAll("label[for]")).find((l) => l.getAttribute("for") === key) || null;
  }
  function mirrorQuestion(group) {
    const label = mirrorLabel(group);
    const text = label ? choiceText(label) : "";
    return text && !PROMPT_ONLY_RE.test(text) ? text.slice(0, 600) : "";
  }
  function realInputsIn(node) {
    return Array.from(node.querySelectorAll('input:not([type="hidden"]), select, textarea')).filter((x) => !isChoiceMirror(x));
  }
  function isChoiceSelected(el) {
    if (!el) return false;
    const a = (n) => el.getAttribute && el.getAttribute(n) || "";
    if (a("aria-pressed") === "true" || a("aria-checked") === "true" || a("aria-selected") === "true") return true;
    const cls = el.className && String(el.className) || "";
    return /(^|[\s_-])(selected|active|is-selected|checked|pressed)($|[\s_-])/i.test(cls);
  }
  var NOT_QUESTION_SEL = '[role="alert"], [aria-live], [class*="error" i], [class*="validation" i], [class*="invalid" i], [class*="helper" i], [class*="hint" i], [class*="message" i], [id*="error" i]';
  var PROMPT_ONLY_RE = /^\s*(this (information|field|question) is required|(this )?(field )?is required|required|please (select|choose|make a selection|answer)(\s+(one|an?\s+(option|value|answer|response|item)|this (question|field)))?(\s+(from (the|this|a) (list|dropdown|options)|below))?|select (one|an option)|choose one)\s*[.*!]*\s*$/i;
  function questionTextOf(node, dropSel) {
    let clone = null;
    try {
      clone = node.cloneNode(true);
      for (const x of clone.querySelectorAll(dropSel + ", " + NOT_QUESTION_SEL)) x.remove();
    } catch (e) {
      return "";
    }
    const t = choiceText(clone);
    return PROMPT_ONLY_RE.test(t) ? "" : t;
  }
  function choiceQuestion(group) {
    const rg = group.closest && group.closest('[role="radiogroup"]');
    if (rg) {
      const by = rg.getAttribute("aria-labelledby") || "";
      const named = by.split(/\s+/).map((id) => {
        try {
          const e = rg.ownerDocument.getElementById(id);
          return e ? choiceText(e) : "";
        } catch (x) {
          return "";
        }
      }).filter(Boolean).join(" ") || rg.getAttribute("aria-label") || "";
      if (named && !PROMPT_ONLY_RE.test(named)) return named.slice(0, 600);
    }
    const labelled = mirrorQuestion(group);
    if (labelled) return labelled;
    let n = group;
    for (let depth = 0; n && depth < 4; depth++, n = n.parentElement) {
      if (isFormLevel(n)) break;
      let groups = 0, fields = 0;
      try {
        groups = n.querySelectorAll(CHOICE_SEL).length;
        fields = realInputsIn(n).length;
      } catch (e) {
        return "";
      }
      if (fields > 0 || groups > group.querySelectorAll(CHOICE_SEL).length) {
        if (depth > 0) break;
      }
      const t = questionTextOf(n, CHOICE_SEL);
      if (t && /[a-z]{3}/i.test(t)) return t.slice(0, 600);
    }
    return "";
  }
  function choiceGroups(root) {
    if (!root || !root.querySelectorAll) return [];
    const byParent = /* @__PURE__ */ new Map();
    let all = [];
    try {
      all = Array.from(root.querySelectorAll(CHOICE_SEL));
    } catch (e) {
      return [];
    }
    for (const b of all) {
      if (b.closest('#tailorcv-sidebar, nav, header, footer, [role="navigation"], [role="tablist"], [role="menu"]')) continue;
      if (notAField(b)) continue;
      if (!isVisible(b)) continue;
      const t = choiceText(b);
      if (!t || t.length > 40 || NAV_TEXT.test(t)) continue;
      const parent = b.closest('[role="radiogroup"]') || b.parentElement;
      if (!parent) continue;
      if (!byParent.has(parent)) byParent.set(parent, []);
      byParent.get(parent).push(b);
    }
    const out = [];
    for (const [group, buttons] of byParent) {
      if (buttons.length < 2 || buttons.length > 6) continue;
      try {
        if (realInputsIn(group).length) continue;
      } catch (e) {
        continue;
      }
      const question = choiceQuestion(group);
      if (!question) continue;
      out.push({ group, buttons, question });
    }
    return out;
  }
  var APP_ROOT_SELECTORS = [
    "form",
    '[role="form"]',
    '[class*="application" i]',
    '[id*="application" i]',
    // Workday. There is no <form> element on a Workday application at all; every
    // step renders inside applyFlowPage. (An earlier version listed
    // "jobApplication" here — an invented id that matched nothing real.)
    '[data-automation-id="applyFlowPage"]',
    '[data-automation-id*="applyFlow" i]',
    '[data-ui="application-form"]',
    // Ashby
    "#application-form",
    // Greenhouse classic
    ".application--form"
    // Lever
  ];
  var SEARCHY = /search|filter|newsletter|subscribe|login|sign ?in|sign ?up|cookie|consent ?banner/i;
  function hasApplicationSignal(el) {
    const has = (sel) => {
      try {
        return !!el.querySelector(sel);
      } catch (e) {
        return false;
      }
    };
    if (has('input[type="file"]')) return true;
    if (has('input[type="email"]') || has('input[type="tel"]')) return true;
    if (has('button[type="submit"], input[type="submit"]')) return true;
    const p = probe();
    if (!p) return false;
    try {
      return p.fillableIn(el).elements.filter(isVisible).length > SEARCH_VETO_MAX_FIELDS;
    } catch (e) {
      return false;
    }
  }
  var SEARCH_VETO_MAX_FIELDS = 3;
  var ACCOUNT_FORM_MAX_FIELDS = 6;
  function isApplicationWithAccount(el) {
    const has = (sel) => {
      try {
        return !!el.querySelector(sel);
      } catch (e) {
        return false;
      }
    };
    if (has('input[type="file"]')) return true;
    const p = probe();
    if (!p) return false;
    try {
      return p.fillableIn(el).elements.filter(isVisible).length > ACCOUNT_FORM_MAX_FIELDS;
    } catch (e) {
      return false;
    }
  }
  function looksLikeNotAnApplication(el) {
    if (!el) return true;
    try {
      if (el.matches('[role="search"]')) return true;
      if (el.querySelector('input[type="password"]') && !isApplicationWithAccount(el)) return true;
      const action = el.getAttribute && el.getAttribute("action") || "";
      const id = el.getAttribute && (el.getAttribute("id") || "") || "";
      const cls = el.className && String(el.className) || "";
      if (SEARCHY.test(action) || SEARCHY.test(id) || SEARCHY.test(cls)) return true;
      if (el.querySelector('input[type="search"]') && !hasApplicationSignal(el)) return true;
    } catch (e) {
    }
    return false;
  }
  function scoreRoot(el, doc) {
    const p = probe();
    if (!p) return null;
    if (looksLikeNotAnApplication(el)) return null;
    if (el.closest && el.closest("#tailorcv-sidebar")) return null;
    const { elements, opaqueHosts } = p.fillableIn(el);
    const visible = elements.filter(isVisible);
    const choices = choiceGroups(el).length;
    if (visible.length + choices < 2) return null;
    let score2 = visible.length + choices;
    const has = (sel) => {
      try {
        return !!el.querySelector(sel);
      } catch (e) {
        return false;
      }
    };
    if (has('input[type="email"]') || has('input[type="tel"]')) score2 += 3;
    if (has('input[type="file"]')) score2 += 3;
    if (has('button[type="submit"], input[type="submit"]')) score2 += 2;
    if ((el.tagName || "").toLowerCase() === "form") score2 += 2;
    const automation = el.getAttribute && el.getAttribute("data-automation-id") || "";
    if (/applyFlow/i.test(automation)) score2 += 4;
    return { root: el, score: score2, fields: visible, opaqueHosts };
  }
  var APPLY_URL_RE = new RegExp([
    /\/apply(\/|$|\?)/.source,
    /\/application(s)?(\/|$|\?)/.source,
    /jobs\.lever\.co\/[^/]+\/[^/]+\/apply/.source,
    /(job-boards|boards)\.greenhouse\.io\/[^/]+\/jobs\//.source,
    /greenhouse\.io\/embed\/job_app/.source,
    /myworkdayjobs\.com\/.*\/job\//.source,
    /\.ashbyhq\.com\/[^/]+\/[0-9a-f-]{8,}/.source,
    /smartrecruiters\.com\/.*\/.*\/?(apply)?/.source,
    /workable\.com\/j\//.source,
    /icims\.com\/jobs\//.source,
    /jobvite\.com\/.*\/job\//.source,
    /bamboohr\.com\/(careers|jobs)\//.source
  ].join("|"), "i");
  function detectAts(url) {
    const u = String(url || "").toLowerCase();
    if (/greenhouse\.io/.test(u)) return "greenhouse";
    if (/lever\.co/.test(u)) return "lever";
    if (/ashbyhq\.com/.test(u)) return "ashby";
    if (/myworkdayjobs\.com|myworkdaysite\.com/.test(u)) return "workday";
    if (/smartrecruiters\.com/.test(u)) return "smartrecruiters";
    if (/workable\.com/.test(u)) return "workable";
    if (/icims\.com/.test(u)) return "icims";
    if (/jobvite\.com/.test(u)) return "jobvite";
    if (/bamboohr\.com/.test(u)) return "bamboohr";
    if (/taleo\.net/.test(u)) return "taleo";
    if (/successfactors\.(com|eu)|\bsapsf\.(com|eu)/.test(u)) return "successfactors";
    if (/oraclecloud\.com\/hcmui\/candidateexperience/.test(u)) return "oracle";
    if (/\/sites\/[^/?#]+\/jobs?\/(preview\/)?\d+/.test(u)) return "oracle";
    return "generic";
  }
  var MIN_CONFIDENT_SCORE = 6;
  function findForm(doc) {
    const d = doc || globalThis.document;
    if (!d || !probe()) return null;
    const chosen = chosenForm(d);
    if (chosen) return chosen;
    const resumeStep = workdayResumeStep(d);
    if (resumeStep) return resumeStep;
    const seen = /* @__PURE__ */ new Set();
    const scored = [];
    for (const sel of APP_ROOT_SELECTORS) {
      let nodes = [];
      try {
        nodes = Array.prototype.slice.call(d.querySelectorAll(sel));
      } catch (e) {
        continue;
      }
      for (const node of nodes) {
        if (seen.has(node)) continue;
        seen.add(node);
        const s = scoreRoot(node, d);
        if (s) scored.push(s);
      }
    }
    if (!scored.length || scored.every((s) => s.fields.length < 3)) {
      const all = probe().fillableIn(d).elements.filter(isVisible).concat(choiceGroups(d.body).map((c) => c.group));
      if (all.length >= 2) {
        const root = commonAncestor(all);
        const s = root && scoreRoot(root, d);
        if (s) scored.push(s);
      }
    }
    if (!scored.length) return null;
    scored.sort((a, b) => b.score - a.score || a.fields.length - b.fields.length);
    const best = ashbyWholeForm(scored[0], d);
    const url = d.defaultView && d.defaultView.location && d.defaultView.location.href || "";
    return {
      root: best.root,
      score: best.score,
      fields: best.fields,
      opaqueHosts: best.opaqueHosts,
      ats: detectAts(url),
      url,
      isForm: best.score >= MIN_CONFIDENT_SCORE || APPLY_URL_RE.test(url)
    };
  }
  var chosenRoot = null;
  function docUrl(d) {
    return d && d.defaultView && d.defaultView.location && d.defaultView.location.href || "";
  }
  function useFormRoot(el) {
    chosenRoot = el && el.ownerDocument ? { el, url: docUrl(el.ownerDocument) } : null;
  }
  function chosenForm(d) {
    if (!chosenRoot) return null;
    const { el, url } = chosenRoot;
    if (!el.isConnected || el.ownerDocument !== d || docUrl(d) !== url) {
      chosenRoot = null;
      return null;
    }
    const { elements, opaqueHosts } = probe().fillableIn(el);
    return {
      root: el,
      score: MIN_CONFIDENT_SCORE,
      fields: elements.filter(isVisible),
      opaqueHosts,
      ats: detectAts(url),
      url,
      isForm: true,
      chosen: true
    };
  }
  function workdayResumeStep(d) {
    const url = d.defaultView && d.defaultView.location && d.defaultView.location.href || "";
    if (detectAts(url) !== "workday") return null;
    let root = null, input = null;
    try {
      root = d.querySelector('[data-automation-id="applyFlowAutoFillPage"]');
      input = root && root.querySelector('input[type="file"]');
    } catch (e) {
      return null;
    }
    if (!input || !isVisible(input)) return null;
    return {
      root,
      score: MIN_CONFIDENT_SCORE,
      fields: [input],
      opaqueHosts: 0,
      ats: "workday",
      url,
      isForm: true,
      resumeStep: true
    };
  }
  var NOT_A_FIELD_SEL = ".ashby-application-form-autofill-uploader";
  function notAField(el) {
    return !!(el && el.closest && el.closest(NOT_A_FIELD_SEL));
  }
  function ashbyWholeForm(best, d) {
    const SEL = ".ashby-application-form-container";
    let parts = [];
    try {
      parts = Array.from(d.querySelectorAll(SEL));
    } catch (e) {
      return best;
    }
    if (parts.length < 2 || !parts.some((c) => c === best.root || c.contains(best.root))) return best;
    const root = commonAncestor(parts);
    if (!root || root === best.root || isFormLevel(root)) return best;
    const p = probe();
    const { elements, opaqueHosts } = p.fillableIn(root);
    const fields = elements.filter((el) => isVisible(el) && !notAField(el));
    return { root, score: best.score, fields, opaqueHosts };
  }
  function commonAncestor(els) {
    let node = els[0];
    for (let i = 1; i < els.length; i++) {
      node = pairAncestor(node, els[i]);
      if (!node) return null;
    }
    while (node && ["body", "html"].includes((node.tagName || "").toLowerCase())) {
      return node;
    }
    return node;
  }
  function pairAncestor(a, b) {
    if (!a || !b) return null;
    if (a === b) return a;
    if (a.contains && a.contains(b)) return a;
    if (b.contains && b.contains(a)) return b;
    let n = a.parentElement;
    while (n) {
      if (n.contains(b)) return n;
      n = n.parentElement;
    }
    return null;
  }
  function looksLikeApplyUrl(url) {
    return APPLY_URL_RE.test(String(url || ""));
  }
  function diagnose(doc) {
    const d = doc || globalThis.document;
    const p = probe();
    const report = { summary: {}, roots: [], fields: [], uncovered: [] };
    if (!p) {
      report.summary.error = "field probe not installed";
      return report;
    }
    const seen = /* @__PURE__ */ new Set();
    for (const sel of APP_ROOT_SELECTORS) {
      let nodes = [];
      try {
        nodes = Array.prototype.slice.call(d.querySelectorAll(sel));
      } catch (e) {
        continue;
      }
      for (const node of nodes.slice(0, 12)) {
        if (seen.has(node)) continue;
        seen.add(node);
        const all = p.fillableIn(node).elements;
        const scored = scoreRoot(node, d);
        report.roots.push({
          selector: sel,
          node: describeNode(node),
          fillable: all.length,
          visible: all.filter(isVisible).length,
          score: scored ? scored.score : null,
          rejected: scored ? "" : rootRejection(node, all)
        });
      }
    }
    const form = findForm(d);
    if (form) {
      for (const row of describeFields(form)) {
        report.fields.push({
          label: String(row.label || "").slice(0, 60),
          kind: row.kind,
          key: row.key,
          filled: row.filled,
          required: row.required,
          readable: row.readable
        });
      }
    }
    const covered = new Set(form ? form.fields : []);
    let candidates = [];
    try {
      candidates = Array.prototype.slice.call(d.querySelectorAll(
        '[aria-haspopup], [role="listbox"], [role="spinbutton"], [role="radio"], [role="checkbox"], [role="switch"], [role="textbox"], [data-automation-id]'
      ));
    } catch (e) {
      candidates = [];
    }
    for (const el of candidates) {
      if (covered.has(el) || el.closest && el.closest("#tailorcv-sidebar")) continue;
      if (el.matches && el.matches(p.FILLABLE_SEL)) continue;
      const role = el.getAttribute("role") || "";
      const automation = el.getAttribute("data-automation-id") || "";
      if (!role && !el.getAttribute("aria-haspopup") && !/input|select|dropdown|radio|checkbox|date|prompt|textbox/i.test(automation)) continue;
      report.uncovered.push({
        node: describeNode(el),
        role,
        automation,
        text: clean(el.textContent).slice(0, 40)
      });
      if (report.uncovered.length >= 40) break;
    }
    report.summary = {
      url: d.defaultView && d.defaultView.location && d.defaultView.location.href || "",
      applyShapedUrl: looksLikeApplyUrl(d.defaultView && d.defaultView.location && d.defaultView.location.href),
      formFound: !!form,
      isForm: !!(form && form.isForm),
      root: form ? describeNode(form.root) : null,
      fieldCount: form ? form.fields.length : 0,
      totalFillableOnPage: p.fillableIn(d).elements.length,
      opaqueHosts: form ? form.opaqueHosts : 0
    };
    return report;
  }
  function rootRejection(node, fillable) {
    if (node.closest && node.closest("#tailorcv-sidebar")) return "inside the TailorCV panel";
    try {
      if (node.matches('[role="search"]')) return "role=search";
      if (node.querySelector('input[type="search"]')) return "contains a search input";
      if (node.querySelector('input[type="password"]') && !isApplicationWithAccount(node)) {
        return "contains a password field (and is login/sign-up sized)";
      }
    } catch (e) {
    }
    const text = `${node.getAttribute("action") || ""} ${node.id || ""} ${node.className || ""}`;
    if (SEARCHY.test(text)) return `id/class/action looks like search/login: ${text.trim().slice(0, 60)}`;
    const visible = fillable.filter(isVisible).length;
    if (visible < 2) return `only ${visible} visible field(s)`;
    return "unknown";
  }
  function describeNode(el) {
    if (!el || !el.tagName) return "";
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : "";
    const automation = el.getAttribute && el.getAttribute("data-automation-id");
    const cls = typeof el.className === "string" && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 2).join(".")}` : "";
    return `${tag}${id}${automation ? `[data-automation-id=${automation}]` : ""}${cls}`.slice(0, 120);
  }
  function isApplicationPage(doc) {
    const form = findForm(doc);
    if (form && form.isForm) return form;
    return tilesOnlyForm(doc) || closedSectionsForm(doc);
  }
  function closedSectionsForm(doc) {
    const d = doc || globalThis.document;
    const url = d.defaultView && d.defaultView.location && d.defaultView.location.href || "";
    if (detectAts(url) !== "successfactors") return null;
    let bar = null;
    try {
      bar = d.querySelector("button.rcmFormSectionTopBar");
    } catch (e) {
      bar = null;
    }
    if (!bar) return null;
    return {
      root: bar.closest("form") || d.body,
      score: 0,
      fields: [],
      opaqueHosts: 0,
      ats: "successfactors",
      url,
      isForm: true,
      sectionsClosed: true
    };
  }
  var TILE_BLOCK_SEL = ".apply-flow-block--tile-profile-items";
  var TILE_SEL = "article.apply-flow-profile-item-tile";
  function profileTileBlocks(doc) {
    const d = doc || globalThis.document;
    let blocks = [];
    try {
      blocks = Array.from(d.querySelectorAll(TILE_BLOCK_SEL));
    } catch (e) {
      return [];
    }
    return blocks.filter(isNodeVisible).map((block) => {
      const heading = block.querySelector(".apply-flow-block__title");
      const title = (heading && heading.textContent || "").replace(/\s+/g, " ").trim();
      const kind = /educat|school|qualification/i.test(title) ? "education" : /experience|employment|work history/i.test(title) ? "experience" : "";
      return { block, kind, title };
    });
  }
  function tilesOnlyForm(doc) {
    const d = doc || globalThis.document;
    const blocks = profileTileBlocks(d).filter((b) => b.kind);
    if (!blocks.length) return null;
    const url = d.defaultView && d.defaultView.location && d.defaultView.location.href || "";
    return {
      root: blocks[0].block.closest("form") || blocks[0].block.parentElement || d.body,
      score: 0,
      fields: [],
      opaqueHosts: 0,
      ats: detectAts(url),
      url,
      isForm: true,
      tilesOnly: true
    };
  }
  function describeFields(form) {
    const p = probe();
    if (!p || !form) return [];
    const out = [];
    const groupKeys = /* @__PURE__ */ new Map();
    const keyCounts = /* @__PURE__ */ new Map();
    const dateGroups = /* @__PURE__ */ new Map();
    const fields = (form.fields || []).concat(orphanFileInputs(form));
    markCheckboxRuns(fields);
    for (const el of fields) {
      if (isListboxCompanion(el)) continue;
      if (isChoiceMirror(el)) continue;
      const dateWrap = dateWrapperOf(el);
      if (dateWrap) {
        const existing = dateGroups.get(dateWrap);
        if (existing) {
          existing.members.push(el);
          continue;
        }
        const row2 = dateRow(dateWrap, el, p, keyCounts);
        dateGroups.set(dateWrap, row2);
        out.push(row2);
        continue;
      }
      let d = p.describeEl(el);
      if (!d && isFileField(el)) {
        const named = form.resumeStep ? "Resume" : uploadGroupLabel(el);
        if (named) {
          d = {
            ident: named,
            kind: "file",
            label: named,
            value: "",
            filled: false,
            invalid: false,
            required: /\*\s*$/.test(named),
            options: null
          };
        }
      }
      if (!d) {
        out.push(unreadable(el, p));
        continue;
      }
      const kind = d.kind;
      const logical = groupIdentity(el, d, kind);
      if (logical && groupKeys.has(logical)) {
        const existing = out[groupKeys.get(logical)];
        existing.members.push(el);
        const label = p.labelFor(el) || el.value || "";
        if (label && !isPlaceholderOption(label)) existing.options.push({ value: el.value || label, label, el });
        if (el.checked && !isPlaceholderOption(label)) {
          existing.filled = true;
          existing.value = label;
        }
        if (p.requiredFor(el)) existing.required = true;
        continue;
      }
      let key = questionSignature(d.ident);
      if (!key) {
        out.push(unreadable(el, p));
        continue;
      }
      const n = (keyCounts.get(key) || 0) + 1;
      keyCounts.set(key, n);
      if (n > 1) key = `${key}#${n}`;
      const row = {
        key,
        el,
        members: [el],
        kind,
        label: (d.label || "").trim() || d.ident,
        ident: d.ident,
        // Collapsed the same way the server engine collapses it: a value is only
        // carried when the field is genuinely filled. An unfilled <select> still
        // reports its placeholder ("Select…") as displayed text, and `value` feeds
        // the anti-downgrade guard, which treats any non-empty current value as a
        // real answer worth protecting — so leaking a placeholder through here
        // makes it refuse a legitimate first "prefer not to answer".
        value: d.filled ? d.value || "" : "",
        filled: !!d.filled,
        invalid: !!d.invalid,
        required: !!d.required,
        options: normalizeOptions(d.options),
        readable: true,
        documentSlot: null,
        hints: fieldHints(el),
        // A separate country-code picker beside a phone box means the box wants
        // the national number only; pasting "+91 98765 43210" into it produces a
        // doubled dial code the form then rejects.
        hasCountryWidget: hasCountryWidget(el),
        // Workday's search-and-tick prompt (Skills, Field of Study): Enter runs
        // the search and each answer is a clicked result. See commitPromptMulti.
        multiPrompt: !!(p.workdayMultiselect && p.workdayMultiselect(el))
      };
      row.label = String(row.label || "").replace(/^\s*\*+\s*/, "");
      if (PLACEHOLDER_LABEL_RE.test(row.label)) {
        const named = sectionNameOf(el) || (PLACEHOLDER_LABEL_RE.test(d.ident) ? "" : d.ident);
        if (named) row.label = named;
      }
      if (kind === "radio" || kind === "checkbox") {
        const label = p.labelFor(el) || el.value || "";
        const blank = kind === "radio" && isPlaceholderOption(label);
        row.options = label && !blank ? [{ value: el.value || label, label, el }] : [];
        row.optionLabel = label;
        if (blank && el.checked) {
          row.filled = false;
          row.value = "";
        }
        if (logical) groupKeys.set(logical, out.length);
      }
      if (isFileField(el)) {
        row.kind = "file";
        let slot = form.resumeStep && "resume" || documentSlotFor(row.label) || documentSlotFor(d.ident) || null;
        if (!slot || UPLOAD_ACTION_RE.test(row.label)) {
          const group = uploadGroupLabel(el);
          const groupSlot = documentSlotFor(group);
          if (group && (groupSlot || UPLOAD_ACTION_RE.test(row.label))) {
            row.label = group;
            slot = groupSlot || slot;
          }
        }
        if (!slot) {
          const heading = sectionHeadingBefore(el);
          const headingSlot = documentSlotFor(heading);
          if (headingSlot) {
            slot = headingSlot;
            row.label = heading;
          }
        }
        if (!slot && CATCH_ALL_UPLOAD_RE.test(row.label) && /cover ?letter/i.test(fieldDescription(el))) {
          slot = "cover_letter";
          row.catchAllUpload = true;
        }
        row.documentSlot = slot;
        row.filled = hasUploadedFile(el);
      }
      out.push(row);
    }
    for (const { group, buttons, question } of choiceGroups(form.root)) {
      let key = questionSignature(question) || `choice ${out.length}`;
      const n = (keyCounts.get(key) || 0) + 1;
      keyCounts.set(key, n);
      if (n > 1) key = `${key}#${n}`;
      const selected = buttons.find(isChoiceSelected);
      out.push({
        key,
        el: group,
        members: buttons,
        kind: "choice",
        label: question,
        ident: key,
        value: selected ? choiceText(selected) : "",
        filled: !!selected,
        invalid: false,
        required: /\*\s*$|\*|\(required\)/.test(question) || labelMarkedRequired(mirrorLabel(group)),
        options: buttons.map((b) => ({ value: choiceText(b), label: choiceText(b), el: b })),
        readable: true,
        documentSlot: null,
        hints: { tag: "choice" }
      });
    }
    for (const zone of dropOnlyZones(form.root)) {
      const label = zoneLabel(zone, p);
      const key = questionSignature(label) || `dropzone ${out.length}`;
      if (keyCounts.has(key)) continue;
      keyCounts.set(key, 1);
      out.push({
        key,
        el: zone,
        members: [zone],
        kind: "file",
        label: label || "File upload",
        ident: key,
        value: "",
        filled: hasUploadedFile(zone),
        invalid: false,
        required: /\*|\(required\)/.test(label),
        options: [],
        readable: true,
        documentSlot: documentSlotFor(label),
        hints: { tag: "dropzone" },
        dropOnly: true
      });
    }
    if (out.some((r) => r.documentSlot === "cover_letter" && !r.catchAllUpload)) {
      for (const r of out) if (r.catchAllUpload) {
        r.documentSlot = null;
        r.catchAllUpload = false;
      }
    }
    const phoneCode = out.find((r) => PHONE_CODE_RE.test(r.label || ""));
    if (phoneCode) {
      for (const row of out) {
        if (row === phoneCode) continue;
        if (row.hints && row.hints.type === "tel" || /\b(phone|mobile)\b/i.test(row.label || "")) {
          if (!/extension|\bext\b|device|type|code/i.test(row.label || "")) row.hasCountryWidget = true;
        }
      }
    }
    for (const row of out) {
      if (row.kind === "date-parts") {
        const now2 = readDateParts(row);
        row.filled = now2.filled;
        row.value = now2.value;
        continue;
      }
      if (row.kind !== "radio" && row.kind !== "checkbox") continue;
      const question = groupLabel(row.members, p);
      if (question && (row.members.length > 1 || row.kind === "radio")) {
        row.label = question;
        if (/\*|✱|\(required\)/i.test(question)) row.required = true;
        const group = row.members[0].closest && row.members[0].closest('fieldset, [role="radiogroup"]');
        if (group && group.getAttribute("aria-required") === "true") row.required = true;
        if (group && labelMarkedRequired(fieldsetQuestionLabel(group, row.members))) row.required = true;
      } else if (row.optionLabel) row.label = row.optionLabel;
    }
    return out;
  }
  var CATCH_ALL_UPLOAD_RE = /\b(additional|other|supporting|supplementary|optional)\b.*\b(attachments?|documents?|files?|materials?)\b|^\s*(attachments?|documents?)\s*\*?\s*$/i;
  function fieldDescription(el) {
    const wrap = el.closest && el.closest(
      '[data-field-path], .ashby-application-form-field-entry, [class*="fieldEntry" i], [class*="field-entry" i], [class*="form-group" i], fieldset'
    );
    if (!wrap || isFormLevel(wrap)) return "";
    try {
      const clone = wrap.cloneNode(true);
      for (const x of clone.querySelectorAll("button, input, select, textarea")) x.remove();
      const doc = wrap.ownerDocument;
      const walker = doc.createTreeWalker(
        clone,
        4
        /* NodeFilter.SHOW_TEXT */
      );
      const parts = [];
      for (let n = walker.nextNode(); n; n = walker.nextNode()) parts.push(n.nodeValue);
      return clean(parts.join(" ")).slice(0, 400);
    } catch (e) {
      return "";
    }
  }
  function unreadable(el, p) {
    return {
      key: "",
      el,
      members: [el],
      kind: "unknown",
      label: (p.labelFor(el) || "").trim(),
      ident: "",
      value: "",
      filled: false,
      invalid: false,
      required: !!p.requiredFor(el),
      options: [],
      readable: false,
      documentSlot: null,
      hints: fieldHints(el)
    };
  }
  var DATE_PART_RE = /dateSection(Month|Day|Year)/i;
  var PHONE_CODE_RE = /\b(phone|dial(ing)?|calling|country)\s*(\/\s*territory\s*)?(phone\s*)?code\b/i;
  function dateWrapperOf(el) {
    const automation = el.getAttribute && el.getAttribute("data-automation-id") || "";
    if (!DATE_PART_RE.test(automation)) return null;
    return el.closest && el.closest('[data-automation-id="dateInputWrapper"]') || el.parentElement;
  }
  function dateRow(wrap, first, p, keyCounts) {
    let label = "";
    const by = wrap.getAttribute && wrap.getAttribute("aria-labelledby");
    if (by) {
      const ref = wrap.ownerDocument.getElementById(by);
      if (ref) label = clean(ref.textContent);
    }
    if (!label) {
      const field = wrap.closest && wrap.closest('[data-automation-id^="formField"]');
      const lab = field && field.querySelector("label, legend");
      if (lab) label = clean(lab.textContent);
    }
    label = label || "Date";
    let key = questionSignature(label) || "date";
    const n = (keyCounts.get(key) || 0) + 1;
    keyCounts.set(key, n);
    if (n > 1) key = `${key}#${n}`;
    return {
      key,
      el: first,
      members: [first],
      kind: "date-parts",
      label,
      ident: label,
      value: "",
      filled: false,
      invalid: false,
      required: /\*/.test(label) || first.getAttribute && first.getAttribute("aria-required") === "true",
      options: [],
      readable: true,
      documentSlot: null,
      hints: { type: "date-parts", tag: "input" }
    };
  }
  function datePartOf(el) {
    const automation = el.getAttribute && el.getAttribute("data-automation-id") || "";
    const m = automation.match(DATE_PART_RE);
    return m ? m[1].toLowerCase() : "";
  }
  function isFileField(el) {
    return el.getAttribute && (el.getAttribute("type") || "").toLowerCase() === "file";
  }
  var UPLOAD_ACTION_RE = /^(attach|upload|browse|choose|select|add|replace)(\s+(a|an|your)?\s*(file|document|resume|cv|another))?\.?$/i;
  var UPLOADED_NAME_RE = /[\w)\]-]\.(pdf|docx?|rtf|txt|odt|pages)\b/i;
  function hasUploadedFile(el) {
    try {
      if (el.files && el.files.length) return true;
    } catch (e) {
    }
    const own = (el.tagName || "").toLowerCase() !== "input" ? el : null;
    if (own && UPLOADED_NAME_RE.test(own.textContent || "")) return true;
    let n = el.parentElement, depth = 0;
    while (n && depth < 6) {
      let files = 0;
      try {
        files = n.querySelectorAll('input[type="file"]').length;
      } catch (e) {
        break;
      }
      if (files > 1) break;
      if (isFormLevel(n)) break;
      if (UPLOADED_NAME_RE.test(n.textContent || "")) return true;
      n = n.parentElement;
      depth++;
    }
    return false;
  }
  var PLACEHOLDER_LABEL_RE = /^\s*(please\s+)?(select|choose)(\s+(one|an?\s+option))?\s*[:.*]?\s*$/i;
  function sectionNameOf(el) {
    const clean3 = (s) => (s || "").replace(/\s+/g, " ").trim();
    try {
      const group = el.closest('[role="group"][aria-labelledby], fieldset');
      if (group && !group.closest("#tailorcv-sidebar")) {
        let text = "";
        if (group.tagName === "FIELDSET") {
          const legend = group.querySelector("legend");
          text = clean3(legend && legend.textContent);
        } else {
          const doc = el.ownerDocument;
          text = clean3(group.getAttribute("aria-labelledby").split(/\s+/).map((id) => {
            const n = doc.getElementById(id);
            return n ? n.textContent : "";
          }).join(" "));
        }
        if (text && text.length <= 80 && !PLACEHOLDER_LABEL_RE.test(text)) return text;
      }
    } catch (e) {
    }
    return sectionHeadingBefore(el);
  }
  function sectionHeadingBefore(el) {
    const doc = el.ownerDocument;
    if (!doc) return "";
    const FOLLOWS = 4;
    let heading = null;
    try {
      for (const h of doc.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')) {
        if (h.closest("#tailorcv-sidebar")) continue;
        if (h.compareDocumentPosition(el) & FOLLOWS) heading = h;
        else break;
      }
      if (!heading) return "";
      for (const other of doc.querySelectorAll('input[type="file"]')) {
        if (other === el) continue;
        const afterHeading = heading.compareDocumentPosition(other) & FOLLOWS;
        const beforeEl = other.compareDocumentPosition(el) & FOLLOWS;
        if (afterHeading && beforeEl) return "";
      }
    } catch (e) {
      return "";
    }
    const text = (heading.textContent || "").replace(/\s+/g, " ").trim();
    return text.length <= 60 ? text : "";
  }
  function uploadGroupLabel(el) {
    const doc = el.ownerDocument;
    if (!doc) return "";
    const text = (n2) => n2 && n2.textContent ? n2.textContent.replace(/\s+/g, " ").trim() : "";
    let n = el.parentElement, depth = 0;
    while (n && depth < 6) {
      let files = 0;
      try {
        files = n.querySelectorAll('input[type="file"]').length;
      } catch (e) {
        break;
      }
      if (files > 1) break;
      if (isFormLevel(n)) break;
      const by = n.getAttribute && n.getAttribute("aria-labelledby") || "";
      if (by) {
        const named2 = by.split(/\s+/).map((id) => {
          try {
            return text(doc.getElementById(id));
          } catch (e) {
            return "";
          }
        }).filter(Boolean).join(" ");
        if (named2 && !UPLOAD_ACTION_RE.test(named2)) return named2;
      }
      if ((n.tagName || "").toLowerCase() === "fieldset") {
        const lg = n.querySelector("legend");
        const named2 = text(lg);
        if (named2 && !UPLOAD_ACTION_RE.test(named2)) return named2;
      }
      let named = "";
      try {
        const texts = Array.from(
          n.querySelectorAll('button, label, legend, [role="button"], h1, h2, h3, h4')
        ).map(text).filter((t) => t && t.length <= 60);
        named = texts.find((t) => documentSlotFor(t)) || "";
        if (!named) {
          named = Array.from(n.querySelectorAll("span, p, strong")).filter((e) => !(e.closest && e.closest('[class*="description" i]'))).map(text).filter((t) => t && t.length <= 60).find((t) => documentSlotFor(t)) || "";
        }
        if (!named && depth === 0) named = texts.find((t) => !UPLOAD_ACTION_RE.test(t)) || "";
      } catch (e) {
      }
      if (named) return named;
      n = n.parentElement;
      depth++;
    }
    return "";
  }
  function orphanFileInputs(form) {
    const root = form && form.root;
    const doc = root && root.ownerDocument;
    if (!doc) return [];
    try {
      const rootHasFiles = root.querySelectorAll('input[type="file"]').length > 0;
      return Array.from(doc.querySelectorAll('input[type="file"]')).filter((el) => !root.contains(el) && !(el.closest && el.closest("form")) && isVisible(el)).filter((el) => !rootHasFiles || documentSlotFor(uploadGroupLabel(el)) === "resume").slice(0, 2);
    } catch (e) {
      return [];
    }
  }
  function isFormLevel(el) {
    const tag = (el.tagName || "").toLowerCase();
    return tag === "form" || tag === "body" || tag === "html" || tag === "main";
  }
  var DROP_ZONE_SEL = [
    '[class*="dropzone" i]',
    '[class*="drop-zone" i]',
    '[class*="filepond" i]',
    '[class*="uppy" i]',
    "[data-uppy]",
    "[data-filepond]"
  ].join(", ");
  function dropOnlyZones(root) {
    if (!root) return [];
    let zones = [];
    try {
      zones = Array.prototype.slice.call(root.querySelectorAll(DROP_ZONE_SEL));
    } catch (e) {
      return [];
    }
    const out = [];
    for (const zone of zones) {
      let hasInput = false;
      try {
        hasInput = !!zone.querySelector('input[type="file"]') || besideFileInput(zone);
      } catch (e) {
        hasInput = true;
      }
      const nested = out.some((other) => zone.contains(other) || other.contains(zone));
      if (!hasInput && !nested && isVisible(zone) && !notAField(zone)) out.push(zone);
    }
    return out;
  }
  function besideFileInput(zone) {
    let n = zone.parentElement;
    for (let i = 0; n && i < 3 && !isFormLevel(n); i++, n = n.parentElement) {
      if (Array.from(n.children).some((c) => (c.tagName || "").toLowerCase() === "input" && (c.getAttribute("type") || "").toLowerCase() === "file")) return true;
    }
    return false;
  }
  function zoneLabel(zone, p) {
    const aria = zone.getAttribute && zone.getAttribute("aria-label");
    if (aria) return aria.trim();
    const viaProbe = p.labelFor(zone);
    if (viaProbe) return viaProbe;
    const prev = zone.previousElementSibling;
    if (prev && /^(label|legend|h[1-6]|p|span|div)$/i.test(prev.tagName || "")) {
      const text = clean(prev.textContent);
      if (text && text.length < 120) return text;
    }
    return clean(zone.textContent).slice(0, 80);
  }
  function groupIdentity(el, d, kind) {
    if (kind !== "radio" && kind !== "checkbox") return null;
    const name = el.getAttribute && el.getAttribute("name");
    if (name && !(kind === "checkbox" && nameIsOwnLabel(el))) return `name:${kind}:${name}`;
    const group = el.closest && el.closest('[role="radiogroup"], fieldset');
    if (group) {
      if (!group.__tcvGroupId) {
        group.__tcvGroupId = `g${Math.random().toString(36).slice(2, 10)}`;
      }
      const run = kind === "checkbox" ? el.__tcvCheckboxRun || 0 : 0;
      return `grp:${kind}:${group.__tcvGroupId}:${run}`;
    }
    return null;
  }
  function nameIsOwnLabel(el) {
    const name = clean(el.getAttribute && el.getAttribute("name")).toLowerCase();
    if (!name) return false;
    const labels = el.labels && el.labels.length ? Array.from(el.labels) : el.closest && el.closest("label") ? [el.closest("label")] : [];
    return labels.some((l) => clean(l.textContent).toLowerCase() === name);
  }
  var CHECKBOX_RUN_GAP_CHARS = 150;
  function textBetween(a, b) {
    const d = a.ownerDocument;
    let root = a.parentElement;
    while (root && !root.contains(b)) root = root.parentElement;
    if (!root) return 0;
    const view = d.defaultView || globalThis;
    const walker = d.createTreeWalker(root, view.NodeFilter.SHOW_TEXT);
    let total = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!(a.compareDocumentPosition(n) & 4)) continue;
      if (!(b.compareDocumentPosition(n) & 2)) break;
      const parent = n.parentElement;
      if (!parent || parent.closest("label, script, style, template")) continue;
      total += n.nodeValue.replace(/\s+/g, " ").trim().length;
      if (total > CHECKBOX_RUN_GAP_CHARS) return total;
    }
    return total;
  }
  function markCheckboxRuns(fields) {
    const byGroup = /* @__PURE__ */ new Map();
    for (const el of fields) {
      if (!el || el.tagName !== "INPUT" || String(el.type).toLowerCase() !== "checkbox") continue;
      if (el.getAttribute("name") && !nameIsOwnLabel(el)) continue;
      const group = el.closest('[role="radiogroup"], fieldset');
      if (!group) continue;
      if (!byGroup.has(group)) byGroup.set(group, []);
      byGroup.get(group).push(el);
    }
    for (const boxes of byGroup.values()) {
      boxes.sort((x, y) => x.compareDocumentPosition(y) & 4 ? -1 : 1);
      let run = 0;
      boxes.forEach((el, i) => {
        if (i > 0 && textBetween(boxes[i - 1], el) > CHECKBOX_RUN_GAP_CHARS) run++;
        el.__tcvCheckboxRun = run;
      });
    }
  }
  function groupLabel(members, p) {
    const el = members[0];
    const lever = p.leverQuestion && p.leverQuestion(el);
    if (lever) return lever;
    const group = el.closest && el.closest('[role="radiogroup"], fieldset');
    if (group) {
      const aria = group.getAttribute && group.getAttribute("aria-label");
      if (aria) return aria.trim();
      const legend = group.querySelector && group.querySelector("legend");
      if (legend) return clean(legend.textContent);
      const viaProbe = p.labelFor(group);
      if (viaProbe) return viaProbe;
      const question = fieldsetQuestionLabel(group, members);
      if (question) return clean(question.textContent);
    }
    let n = el.parentElement, depth = 0;
    while (n && depth < 6) {
      if (members.every((m) => n.contains(m))) {
        const found = questionLabelIn(n);
        if (found) return found;
      }
      n = n.parentElement;
      depth++;
    }
    return "";
  }
  function fieldsetQuestionLabel(group, members) {
    const ids = new Set(members.map((m) => m.id).filter(Boolean));
    const doc = group.ownerDocument;
    let labels = [];
    try {
      labels = Array.from(group.querySelectorAll("label"));
    } catch (e) {
      return null;
    }
    return labels.find((label) => {
      if (label.querySelector(probe().CONTROL_SEL)) return false;
      const target = label.getAttribute("for");
      if (!target || ids.has(target)) return false;
      if (doc && doc.getElementById(target)) return false;
      return !!clean(label.textContent);
    }) || null;
  }
  function labelMarkedRequired(label) {
    const cls = label && label.className && String(label.className) || "";
    return /(^|[\s_-])required($|[\s_-])/i.test(cls);
  }
  function questionLabelIn(node) {
    let labels = null;
    try {
      labels = node.querySelectorAll("label, legend");
    } catch (e) {
      return "";
    }
    for (const label of labels) {
      if (label.querySelector && label.querySelector(probe().CONTROL_SEL)) continue;
      if (label.getAttribute && label.getAttribute("for")) continue;
      const text = clean(label.textContent);
      if (text && !/^(yes|no|n\/a|other|male|female)$/i.test(text)) return text;
    }
    return "";
  }
  function clean(text) {
    return String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  }
  function normalizeOptions(options) {
    if (!Array.isArray(options)) return [];
    return options.map((o) => typeof o === "string" ? { value: o, label: o } : o);
  }
  function hasCountryWidget(el) {
    let n = el.parentElement, depth = 0;
    while (n && depth < 3) {
      try {
        const found = n.querySelector(
          '[class*="country" i], [class*="dial" i], [data-country], [class*="flag" i]'
        );
        if (found && found !== el) return true;
      } catch (e) {
      }
      n = n.parentElement;
      depth++;
    }
    return false;
  }
  function fieldHints(el) {
    const g = (a) => el.getAttribute && el.getAttribute(a) || "";
    const picker = datePickerHost(el);
    return {
      type: g("type").toLowerCase(),
      placeholder: g("placeholder") || picker && picker.getAttribute("placeholder") || "",
      format: picker && picker.getAttribute("format-pattern") || "",
      pattern: g("pattern"),
      maxLength: el.maxLength > 0 ? el.maxLength : null,
      autocomplete: g("autocomplete").toLowerCase(),
      inputmode: g("inputmode").toLowerCase(),
      multiple: el.multiple === true,
      tag: (el.tagName || "").toLowerCase(),
      // A SuccessFactors picklist: its options read are one page of the list,
      // and the rest are found by searching its server.
      paged: !!picklistButton(el)
    };
  }
  var MAX_OPTIONS_READ = 200;
  async function readComboboxOptions(row) {
    const p = probe();
    if (!p || !row || !row.el) return [];
    const el = row.el;
    const existing = p.listboxFor(el);
    if (existing) {
      const labels = optionLabelsIn(existing);
      if (labels.length) return labels;
    }
    const stale = new Set(visibleOptionNodes(p));
    try {
      scrollIntoView(el);
      clickOpen(el);
      let labels = await waitForOptions(stale, TIMING.optionWaitMs, el);
      if (!labels.length && (picklistButton(el) || isOpen(el) && showsPlaceholder(p, stale))) {
        labels = await waitForOptions(stale, TIMING.remoteSearchMs, el);
      }
      return labels;
    } catch (e) {
      return [];
    } finally {
      dismissListbox(el);
    }
  }
  function isOpen(el) {
    for (let n = el, i = 0; n && i < 3; n = n.parentElement, i++) {
      if (n.getAttribute && n.getAttribute("aria-expanded") === "true") return true;
    }
    return false;
  }
  function showsPlaceholder(p, stale) {
    return visibleOptionNodes(p).some((n) => !stale.has(n) && isDisabledOption(n));
  }
  function isDisabledOption(n) {
    return !!(n.getAttribute && n.getAttribute("aria-disabled") === "true") || isBlankOption(n);
  }
  function isBlankOption(n) {
    return /^\s*no selection\s*$/i.test(n && n.textContent || "");
  }
  function datePickerHost(el) {
    let root = el && el.getRootNode && el.getRootNode();
    for (let i = 0; root && root.nodeType === 11 && i < 6; i++) {
      const host = root.host;
      if (host && /date-picker/i.test(host.tagName || "")) return host;
      root = host && host.getRootNode && host.getRootNode();
    }
    return null;
  }
  function optionLabelsIn(node) {
    const p = probe();
    const nodes = p && p.optionNodes ? p.optionNodes(node) : [];
    const out = [];
    for (const n of nodes) {
      if (isChosenValue(n) || isDisabledOption(n)) continue;
      const t = optionLabel(n);
      if (t && out.length < MAX_OPTIONS_READ) out.push(t);
    }
    return out;
  }
  function visibleOptionNodes(p) {
    if (!p || !p.optionNodes) return [];
    try {
      return p.optionNodes(globalThis.document).filter((n) => isNodeVisible(n));
    } catch (e) {
      return [];
    }
  }
  function ownOptions(doc, el, nodes) {
    const ref = (n) => n && n.getAttribute && (n.getAttribute("aria-controls") || n.getAttribute("aria-owns")) || "";
    let mine = null;
    let named = "";
    for (let n = el, i = 0; n && i < 4 && !named; n = n.parentElement, i++) {
      named = ref(n).split(/\s+/)[0];
      if (named) {
        try {
          mine = doc.getElementById(named);
        } catch (e) {
          mine = null;
        }
      }
    }
    if (mine) {
      const inMine = nodes.filter((n) => mine.contains(n));
      if (inMine.length) return inMine;
    }
    if (picklistButton(el)) {
      const prefix = named.split(":")[0] + ":";
      return prefix.length > 1 ? nodes.filter((n) => String(n.id || "").startsWith(prefix)) : [];
    }
    return nodes.filter((n) => {
      const lb = n.closest && n.closest('[role="listbox"]');
      if (!lb || !lb.id) return true;
      let owner = null;
      try {
        owner = doc.querySelector(`[aria-controls~="${lb.id}"], [aria-owns~="${lb.id}"]`);
      } catch (e) {
        owner = null;
      }
      return !owner || owner === el || owner.contains(el) || el.contains(owner);
    });
  }
  function waitForOptions(stale, timeout, el) {
    const skip = stale || /* @__PURE__ */ new Set();
    return new Promise((resolve2) => {
      const doc = globalThis.document;
      const p = probe();
      const read = () => {
        if (!p || !p.optionNodes) return [];
        const out = [];
        const nodes = p.optionNodes(doc);
        for (const n of el ? ownOptions(doc, el, nodes) : nodes) {
          if (skip.has(n) || !isNodeVisible(n) || isChosenValue(n) || isDisabledOption(n)) continue;
          const t = optionLabel(n);
          if (t && out.length < MAX_OPTIONS_READ) out.push(t);
        }
        return out;
      };
      const immediate = read();
      if (immediate.length) {
        resolve2(immediate);
        return;
      }
      let done2 = false;
      const finish = (labels) => {
        if (done2) return;
        done2 = true;
        try {
          obs.disconnect();
        } catch (e) {
        }
        clearTimeout(timer);
        resolve2(labels);
      };
      const obs = new globalThis.MutationObserver(() => {
        const labels = read();
        if (labels.length) finish(labels);
      });
      try {
        obs.observe(doc.body, { childList: true, subtree: true });
      } catch (e) {
      }
      const timer = setTimeout(() => finish(read()), timeout == null ? TIMING.optionWaitMs : timeout);
    });
  }
  function scrollIntoView(el) {
    try {
      const p = probe();
      const node = p && p.fieldWrapper(el) || el;
      if (node.scrollIntoView) node.scrollIntoView({ block: "center", inline: "nearest" });
    } catch (e) {
    }
  }
  function clickOpen(el) {
    const p = probe();
    const target = pickClickTarget(el, p);
    try {
      target.focus({ preventScroll: true });
    } catch (e) {
      try {
        target.focus();
      } catch (_) {
      }
    }
    const win = el.ownerDocument && el.ownerDocument.defaultView || globalThis;
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      try {
        const Ctor = type.startsWith("pointer") && win.PointerEvent ? win.PointerEvent : win.MouseEvent;
        target.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, view: win, button: 0 }));
      } catch (e) {
      }
    }
  }
  function picklistButton(el) {
    if (!el || !/\brcmpaginatedselectinput\b/.test(String(el.className || ""))) return null;
    const box = el.parentElement;
    try {
      return box && box.querySelector("button.rcmpaginatedselectbutton") || null;
    } catch (e) {
      return null;
    }
  }
  function controlAncestor(el) {
    for (let n = el && el.parentElement, i = 0; n && i < 6; n = n.parentElement, i++) {
      if (Array.from(n.classList || []).some((c) => /(^|[-_])control$/i.test(c))) return n;
    }
    return null;
  }
  function pickClickTarget(el, p) {
    const role = el.getAttribute && el.getAttribute("role");
    if (role === "combobox") {
      const sf = picklistButton(el);
      if (sf) return sf;
      const ctl = controlAncestor(el);
      if (ctl && ctl !== el) return ctl;
      return el;
    }
    if (role === "button") return el;
    if ((el.tagName || "").toLowerCase() === "button") return el;
    const wrap = p && p.rsContainer(el) || el.parentElement;
    if (wrap) {
      let ctl = null;
      try {
        ctl = wrap.querySelector('[role="combobox"], [role="button"], [class*="control"]');
      } catch (e) {
        ctl = null;
      }
      if (ctl) return ctl;
    }
    return el;
  }
  function liveMember(el, row) {
    if (!el || el.isConnected) return el;
    const scope = row.scope && row.scope.isConnected ? row.scope : null;
    const id = el.getAttribute && el.getAttribute("id");
    if (!scope || !id) return el;
    try {
      return Array.from(scope.querySelectorAll("[id]")).find((n) => n.id === id) || el;
    } catch (e) {
      return el;
    }
  }
  function readDateParts(row) {
    const parts = {};
    for (const member of row.members || []) {
      const el = liveMember(member, row);
      if (!el.isConnected) continue;
      const part = datePartOf(el);
      if (part) parts[part] = String(el.value || "").trim();
    }
    for (const k of ["month", "day"]) {
      if (/^\d$/.test(parts[k] || "")) parts[k] = "0" + parts[k];
    }
    const order = ["month", "day", "year"].filter((k) => k in parts);
    const values = order.map((k) => parts[k]);
    const filled = order.length > 0 && values.every(Boolean);
    const invalid = (row.members || []).some((el) => el.getAttribute && el.getAttribute("aria-invalid") === "true");
    return {
      value: filled ? values.join("/") : "",
      filled,
      invalid,
      required: !!row.required,
      parts
    };
  }
  function dismissListbox(el) {
    try {
      const target = el && el.isConnected ? el : globalThis.document.activeElement;
      if (!target) return;
      if (inPopup(target)) {
        const active = (target.ownerDocument || globalThis.document).activeElement;
        if (active && active !== target.ownerDocument.body && typeof active.blur === "function" && (active === target || target.contains(active) || active.contains(target))) {
          active.blur();
        }
        return;
      }
      for (const type of ["keydown", "keyup"]) {
        target.dispatchEvent(new globalThis.KeyboardEvent(type, {
          key: "Escape",
          code: "Escape",
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true
        }));
      }
    } catch (e) {
    }
  }
  var POPUP_SEL = 'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"], [class*="MuiDialog-"], [class*="MuiModal-"]';
  function inPopup(el) {
    try {
      return !!(el.closest && el.closest(POPUP_SEL));
    } catch (e) {
      return false;
    }
  }
  var BLOCK_TAGS = /* @__PURE__ */ new Set([
    "P",
    "DIV",
    "LI",
    "BR",
    "UL",
    "OL",
    "DL",
    "DT",
    "DD",
    "TABLE",
    "TR",
    "TD",
    "TH",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "SECTION",
    "ARTICLE",
    "HEADER",
    "FOOTER",
    "BLOCKQUOTE",
    "PRE",
    "HR",
    "ADDRESS",
    "FIGCAPTION"
  ]);
  function optionLabel(node) {
    if (!node) return "";
    const parts = [];
    const walk = (n) => {
      for (let c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) {
          parts.push(c.nodeValue);
          continue;
        }
        if (c.nodeType !== 1) continue;
        const block = BLOCK_TAGS.has(String(c.tagName || "").toUpperCase());
        if (block) parts.push(" ");
        walk(c);
        if (block) parts.push(" ");
      }
    };
    walk(node);
    return parts.join("").replace(/\s+/g, " ").trim();
  }
  function reprobe(row) {
    const p = probe();
    if (!p || !row) return null;
    if (row.kind === "date-parts") return readDateParts(row);
    if (row.kind === "choice") {
      const selected = (row.members || []).find((b) => b.isConnected && isChoiceSelected(b));
      return {
        value: selected ? choiceText(selected) : "",
        filled: !!selected,
        invalid: false,
        required: !!row.required
      };
    }
    let el = row.el;
    if (!el || !el.isConnected) {
      el = reresolve(row);
      if (!el) return null;
      row.el = el;
    }
    const d = p.describeEl(el);
    if (!d) return null;
    if (row.kind === "radio" || row.kind === "checkbox") {
      const checked = row.members.filter((x) => x.isConnected && x.checked && !isPlaceholderOption(p.labelFor(x) || x.value || ""));
      return {
        value: checked.map((x) => p.labelFor(x) || x.value || "").filter(Boolean).join(" | "),
        filled: checked.length > 0,
        invalid: checked.length > 0 && !!d.invalid,
        required: !!d.required
      };
    }
    return {
      value: d.value || "",
      filled: !!d.filled,
      invalid: !!d.invalid,
      required: !!d.required
    };
  }
  function reresolve(row) {
    const p = probe();
    const doc = globalThis.document;
    if (!p || !row.ident) return null;
    const scope = row.scope && row.scope.isConnected ? row.scope : null;
    const root = scope || doc;
    const esc2 = (s) => String(s).replace(/["\\]/g, "\\$&");
    for (const sel of [`[name="${esc2(row.ident)}"]`, `#${cssId(row.ident)}`]) {
      if (!sel || sel === "#") continue;
      let el = null;
      try {
        el = root.querySelector(sel);
      } catch (e) {
        el = null;
      }
      if (el && isVisible(el)) return el;
    }
    const fields = scope ? p.fillableIn(scope).elements : (findForm(doc) || {}).fields || [];
    if (!fields.length) return null;
    for (const el of fields) {
      const d = p.describeEl(el);
      if (d && questionSignature(d.ident) === row.key.split("#")[0]) return el;
    }
    return null;
  }
  function cssId(ident) {
    return /^[A-Za-z_][\w-]*$/.test(ident) ? ident : "";
  }

  // src/autofill/countries.js
  var TABLE = `
Afghanistan|Afghan
Albania|Albanian
Algeria|Algerian
Andorra|Andorran
Angola|Angolan
Antigua and Barbuda|Antiguan
Argentina|Argentine|Argentinian
Armenia|Armenian
Australia|Australian
Austria|Austrian
Azerbaijan|Azerbaijani
Bahamas|The Bahamas|Bahamian
Bahrain|Bahraini
Bangladesh|Bangladeshi
Barbados|Barbadian
Belarus|Belarusian
Belgium|Belgian
Belize|Belizean
Benin|Beninese
Bhutan|Bhutanese
Bolivia|Plurinational State of Bolivia|Bolivia, Plurinational State of|Bolivian
Bosnia and Herzegovina|Bosnian
Botswana|Motswana|Botswanan
Brazil|Brazilian
Brunei|Brunei Darussalam|Bruneian
Bulgaria|Bulgarian
Burkina Faso|Burkinabe
Burundi|Burundian
Cabo Verde|Cape Verde|Cape Verdean
Cambodia|Cambodian
Cameroon|Cameroonian
Canada|Canadian
Central African Republic|Central African
Chad|Chadian
Chile|Chilean
China|People's Republic of China|PRC|Chinese
Colombia|Colombian
Comoros|Comoran
Congo|Republic of the Congo|Congo, Republic of the|Congolese
Democratic Republic of the Congo|DR Congo|DRC|Congo, Democratic Republic of the|Congo, The Democratic Republic of the
Costa Rica|Costa Rican
Cote d'Ivoire|C\xF4te d'Ivoire|Ivory Coast|Ivorian
Croatia|Croatian
Cuba|Cuban
Cyprus|Cypriot
Czech Republic|Czechia|Czech
Denmark|Danish|Dane
Djibouti|Djiboutian
Dominica|Dominican (Dominica)
Dominican Republic|Dominican
Ecuador|Ecuadorian
Egypt|Egyptian
El Salvador|Salvadoran
Equatorial Guinea|Equatoguinean
Eritrea|Eritrean
Estonia|Estonian
Eswatini|Swaziland|Swazi
Ethiopia|Ethiopian
Fiji|Fijian
Finland|Finnish|Finn
France|French
Gabon|Gabonese
Gambia|The Gambia|Gambian
Georgia|Georgian
Germany|German
Ghana|Ghanaian
Greece|Greek
Grenada|Grenadian
Guatemala|Guatemalan
Guinea|Guinean
Guinea-Bissau|Bissau-Guinean
Guyana|Guyanese
Haiti|Haitian
Honduras|Honduran
Hong Kong|Hong Kong SAR|Hong Kong SAR China|Hong Kong SAR, China|Hong Konger
Hungary|Hungarian
Iceland|Icelandic|Icelander
India|Republic of India|Indian
Indonesia|Indonesian
Iran|Iran, Islamic Republic of|Islamic Republic of Iran|Iranian
Iraq|Iraqi
Ireland|Republic of Ireland|Irish
Israel|Israeli
Italy|Italian
Jamaica|Jamaican
Japan|Japanese
Jordan|Jordanian
Kazakhstan|Kazakhstani|Kazakh
Kenya|Kenyan
Kiribati|I-Kiribati
Kosovo|Kosovar
Kuwait|Kuwaiti
Kyrgyzstan|Kyrgyz
Laos|Lao People's Democratic Republic|Lao|Laotian
Latvia|Latvian
Lebanon|Lebanese
Lesotho|Basotho
Liberia|Liberian
Libya|Libyan
Liechtenstein|Liechtensteiner
Lithuania|Lithuanian
Luxembourg|Luxembourgish|Luxembourger
Macau|Macao|Macao SAR China|Macanese
Madagascar|Malagasy
Malawi|Malawian
Malaysia|Malaysian
Maldives|Maldivian
Mali|Malian
Malta|Maltese
Marshall Islands|Marshallese
Mauritania|Mauritanian
Mauritius|Mauritian
Mexico|Mexican
Micronesia|Micronesia, Federated States of|Micronesian
Moldova|Moldova, Republic of|Republic of Moldova|Moldovan
Monaco|Monegasque
Mongolia|Mongolian
Montenegro|Montenegrin
Morocco|Moroccan
Mozambique|Mozambican
Myanmar|Burma|Burmese
Namibia|Namibian
Nauru|Nauruan
Nepal|Nepalese|Nepali
Netherlands|The Netherlands|Holland|Dutch
New Zealand|New Zealander
Nicaragua|Nicaraguan
Niger|Nigerien
Nigeria|Nigerian
North Korea|Korea, Democratic People's Republic of|Democratic People's Republic of Korea|North Korean
North Macedonia|Macedonia|Macedonian
Norway|Norwegian
Oman|Omani
Pakistan|Pakistani
Palau|Palauan
Palestine|Palestine, State of|State of Palestine|Palestinian Territory|Palestinian
Panama|Panamanian
Papua New Guinea|Papua New Guinean
Paraguay|Paraguayan
Peru|Peruvian
Philippines|The Philippines|Filipino|Philippine
Poland|Polish
Portugal|Portuguese
Puerto Rico|Puerto Rican
Qatar|Qatari
Romania|Romanian
Russia|Russian Federation|Russian
Rwanda|Rwandan
Saint Kitts and Nevis|Kittitian
Saint Lucia|Saint Lucian
Saint Vincent and the Grenadines|Vincentian
Samoa|Samoan
San Marino|Sammarinese
Sao Tome and Principe|S\xE3o Tom\xE9 and Pr\xEDncipe|Santomean
Saudi Arabia|Saudi|Saudi Arabian
Senegal|Senegalese
Serbia|Serbian
Seychelles|Seychellois
Sierra Leone|Sierra Leonean
Singapore|Singaporean
Slovakia|Slovak Republic|Slovak
Slovenia|Slovenian|Slovene
Solomon Islands|Solomon Islander
Somalia|Somali
South Africa|South African
South Korea|Korea, Republic of|Republic of Korea|Korea|Korean|South Korean
South Sudan|South Sudanese
Spain|Spanish|Spaniard
Sri Lanka|Sri Lankan
Sudan|Sudanese
Suriname|Surinamese
Sweden|Swedish|Swede
Switzerland|Swiss
Syria|Syrian Arab Republic|Syrian
Taiwan|Taiwan, Province of China|Taiwanese
Tajikistan|Tajik
Tanzania|Tanzania, United Republic of|United Republic of Tanzania|Tanzanian
Thailand|Thai
Timor-Leste|East Timor|Timorese
Togo|Togolese
Tonga|Tongan
Trinidad and Tobago|Trinidadian|Tobagonian
Tunisia|Tunisian
Turkey|T\xFCrkiye|Turkiye|Turkish
Turkmenistan|Turkmen
Tuvalu|Tuvaluan
Uganda|Ugandan
Ukraine|Ukrainian
United Arab Emirates|UAE|Emirati
United Kingdom|UK|U.K.|Great Britain|Britain|British|England|Scotland|Wales|Northern Ireland|English|Scottish|Welsh
United States|United States of America|USA|U.S.A.|US|U.S.|America|American
Uruguay|Uruguayan
Uzbekistan|Uzbek
Vanuatu|Ni-Vanuatu
Vatican City|Holy See|Holy See (Vatican City State)
Venezuela|Venezuela, Bolivarian Republic of|Venezuelan
Vietnam|Viet Nam|Vietnamese
Yemen|Yemeni
Zambia|Zambian
Zimbabwe|Zimbabwean
`;
  var CASE_SENSITIVE = /* @__PURE__ */ new Set(["US", "U.S.", "UK", "U.K.", "USA", "U.S.A.", "UAE", "PRC", "DRC"]);
  var ENTRIES = TABLE.trim().split("\n").map((line) => {
    const names = line.split("|").map((s) => s.trim()).filter(Boolean);
    return { name: names[0], names };
  });
  function norm(text) {
    return String(text == null ? "" : text).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\./g, "").replace(/[^a-z0-9]+/g, " ").trim().replace(/^the /, "");
  }
  var BY_NAME = /* @__PURE__ */ new Map();
  for (const e of ENTRIES) {
    for (const n of e.names) {
      const k = norm(n);
      if (k && !BY_NAME.has(k)) BY_NAME.set(k, e.name);
    }
  }
  var COUNTRY_NAMES = ENTRIES.map((e) => e.name);
  function countryOf(text, inParens = false) {
    const raw = String(text == null ? "" : text).trim();
    if (!raw) return "";
    const whole = BY_NAME.get(norm(raw));
    if (whole) return whole;
    const outside = BY_NAME.get(norm(raw.replace(/\([^)]*\)/g, " ")));
    if (outside) return outside;
    if (inParens) {
      const inside = /\(([^)]+)\)/.exec(raw);
      if (inside) {
        const c = BY_NAME.get(norm(inside[1]));
        if (c) return c;
      }
    }
    return BY_NAME.get(norm(raw.split(/\s*[›>]\s*|\s[-–—:]\s/)[0])) || "";
  }
  function countryShapes(country) {
    const e = ENTRIES.find((x) => x.name === country);
    return e ? e.names.slice() : country ? [country] : [];
  }
  var labelOf = (o) => typeof o === "string" ? o : o && o.label || "";
  function countryOption(country, options) {
    if (!country) return null;
    const labels = (options || []).map(labelOf);
    const same = labels.filter((l) => countryOf(l) === country);
    if (!same.length) return null;
    return same.find((l) => norm(l) === norm(country)) || same[0];
  }
  function countryShare(options) {
    const labels = (options || []).map(labelOf).filter(Boolean);
    if (!labels.length) return 0;
    return labels.filter((l) => countryOf(l)).length / labels.length;
  }
  function countryNamedIn(question) {
    const raw = String(question || "");
    const padded = " " + norm(raw) + " ";
    const hits = [];
    for (const e of ENTRIES) {
      for (const n of e.names) {
        if (CASE_SENSITIVE.has(n)) {
          const esc2 = n.replace(/\./g, "\\.");
          if (new RegExp(`(^|[^A-Za-z.])${esc2}(?![A-Za-z])`).test(raw)) hits.push([e.name, norm(n)]);
          continue;
        }
        const k = norm(n);
        if (k.length > 2 && padded.includes(" " + k + " ")) hits.push([e.name, k]);
      }
    }
    const kept = hits.filter(([c, k]) => !hits.some(([c2, k2]) => c2 !== c && k2 !== k && (" " + k2 + " ").includes(" " + k + " ")));
    const countries = new Set(kept.map(([c]) => c));
    return countries.size === 1 ? Array.from(countries)[0] : "";
  }

  // src/autofill/saved.js
  var SAME_KIND = 0.6;
  var ENUMERATOR_RE = /^(\([a-z0-9]{1,2}\)|[a-z]\)|\d{1,2}[.)])\s+/;
  var PLACEHOLDER_RE = /^(select|choose|please select|please choose)( one| an option)?$|^no selection$/;
  var YES_NO_RE = /^(yes|no)\b/;
  var labelOf2 = (o) => typeof o === "string" ? o : o && o.label || "";
  function normalizeOption(text) {
    let s = String(text == null ? "" : text).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    s = s.replace(ENUMERATOR_RE, "");
    return s.replace(/[^a-z0-9]+/g, " ").trim();
  }
  function real(labels) {
    const out = [];
    for (const o of labels || []) {
      const raw = labelOf2(o);
      const norm3 = normalizeOption(raw);
      if (norm3 && !PLACEHOLDER_RE.test(norm3)) out.push([raw, norm3]);
    }
    return out;
  }
  function listKind(labels) {
    const rows = real(labels);
    if (!rows.length) return "other";
    if (rows.every(([raw, n]) => YES_NO_RE.test(n) || looksLikeDecline(raw)) && rows.some(([, n]) => YES_NO_RE.test(n))) return "yesno";
    if (countryShare(rows.map(([raw]) => raw)) >= 0.5) return "countries";
    return "other";
  }
  function kindScore(a, b) {
    const ka = listKind(a), kb = listKind(b);
    if (ka === kb && (ka === "yesno" || ka === "countries")) return 1;
    const sa = new Set(real(a).map(([, n]) => n));
    const sb = new Set(real(b).map(([, n]) => n));
    if (!sa.size || !sb.size) return 0;
    let both = 0;
    for (const n of sa) if (sb.has(n)) both++;
    return both / (sa.size + sb.size - both);
  }
  function exact(answer, rows) {
    const want = normalizeOption(answer);
    if (!want) return null;
    const hit = rows.find(([, n]) => n === want);
    return hit ? hit[0] : null;
  }
  function pickSavedVariant(entry, labels) {
    let best = null, bestScore = 0;
    for (const v of entry && entry.variants || []) {
      if (!v || !v.options || !v.options.length) continue;
      const score2 = kindScore(v.options, labels);
      if (score2 >= SAME_KIND && score2 >= bestScore) {
        best = v;
        bestScore = score2;
      }
    }
    return best;
  }
  function pickSaved(entry, labels) {
    const rows = real(labels);
    if (!rows.length || !entry) return null;
    if (!(entry.variants || []).some((v) => v && v.options && v.options.length)) return exact(entry.answer, rows);
    const best = pickSavedVariant(entry, labels);
    if (!best) return null;
    const answer = String(best.answer || "");
    const hit = exact(answer, rows);
    if (hit) return hit;
    const kind = listKind(labels);
    if (kind === "countries") {
      const country = countryOf(answer);
      return country ? countryOption(country, rows.map(([raw]) => raw)) : null;
    }
    if (kind === "yesno") {
      const m = normalizeOption(answer).match(YES_NO_RE);
      if (m) {
        const same = rows.filter(([, n]) => n.split(" ")[0] === m[1]);
        return same.length === 1 ? same[0][0] : null;
      }
    }
    return null;
  }

  // src/autofill/salary.js
  var CODES = new Set("AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG".split(" "));
  var DOLLARS = /* @__PURE__ */ new Set([
    "USD",
    "CAD",
    "AUD",
    "SGD",
    "HKD",
    "NZD",
    "TWD",
    "MXN",
    "BSD",
    "BBD",
    "BZD",
    "BMD",
    "BND",
    "FJD",
    "GYD",
    "JMD",
    "KYD",
    "LRD",
    "NAD",
    "SBD",
    "SRD",
    "TTD",
    "XCD"
  ]);
  var CANON_RE = /^([A-Z]{3}) (\d+(?:\.\d+)?) per (year|month|hour)$/;
  var MARKS = [
    [/\bus\$|\busd\b|\bus dollars?\b/i, "USD"],
    [/\bc\$|\bca\$|\bcad\b/i, "CAD"],
    [/\ba\$|\bau\$|\baud\b/i, "AUD"],
    [/\bs\$|\bsgd\b/i, "SGD"],
    [/\bhk\$|\bhkd\b/i, "HKD"],
    [/\bnz\$|\bnzd\b/i, "NZD"],
    [/₹|\brs\.?(?=\s|\d|$)|\binr\b|\brupees?\b|\blpa\b|\blakhs?\b|\blacs?\b|\bcrores?\b|\bctc\b/i, "INR"],
    [/€|\beur\b|\beuros?\b/i, "EUR"],
    [/£|\bgbp\b|\bpounds?\b/i, "GBP"],
    [/\bcn¥|\brmb\b|\byuan\b|\bcny\b/i, "CNY"],
    [/¥|\byen\b|\bjpy\b/i, "JPY"],
    [/\baed\b|\bdirhams?\b/i, "AED"],
    [/₩|\bkrw\b|\bwon\b/i, "KRW"],
    [/₱|\bphp\b|\bpesos? \(ph\)/i, "PHP"],
    [/₦|\bngn\b|\bnaira\b/i, "NGN"],
    [/\$/, "USD"]
  ];
  var RANGE_RE = /\d\s*[kKlLmM]?\s*(?:-|–|—|\bto\b)\s*\d/;
  var AMOUNT_RE = /(\d+(?:\.\d+)?)\s*(k\b|m\b|mn\b|million\b|l\b|lpa\b|lakhs?\b|lacs?\b|cr\b|crores?\b)?/i;
  function currencyIn(text) {
    const code = String(text).match(/\b([A-Z]{3})\b/);
    if (code && CODES.has(code[1])) return code[1];
    for (const [re, cur] of MARKS) if (re.test(text)) return cur;
    return "";
  }
  function scaled(n, unit) {
    const u = String(unit || "").toLowerCase();
    if (u === "k") return n * 1e3;
    if (u === "m" || u === "mn" || u === "million") return n * 1e6;
    if (/^(l|lpa|lakhs?|lacs?)$/.test(u)) return n * 1e5;
    if (/^(cr|crores?)$/.test(u)) return n * 1e7;
    return n;
  }
  function parseSalary(text) {
    const t = String(text == null ? "" : text).trim();
    if (!t) return null;
    const m = t.match(CANON_RE);
    if (m && CODES.has(m[1])) return { cur: m[1], amount: +m[2], period: m[3] };
    let cur = currencyIn(t);
    if (RANGE_RE.test(t)) return null;
    const n = t.replace(/(\d),(?=\d)/g, "$1").match(AMOUNT_RE);
    if (!n) return null;
    const unit = (n[2] || "").toLowerCase();
    const amount = scaled(+n[1], unit);
    if (/^(l|lpa|lakhs?|lacs?|cr|crores?)$/.test(unit)) cur = cur || "INR";
    if (!(amount > 0)) return null;
    const period = /\b(per\s*month|monthly|\/\s*month|\/\s*mo\b|p\.?\s?m\.?\b|a month)\b/i.test(t) ? "month" : /\b(per\s*hour|hourly|\/\s*h(ou)?r\b|an hour)\b/i.test(t) ? "hour" : "year";
    return { cur, amount: Math.round(amount * 100) / 100, period };
  }
  function periodAsked(text) {
    if (/\b(per\s*hour|hourly|\/\s*h(ou)?r\b|hour rate|hourly rate)\b/i.test(text)) return "hour";
    if (/\b(per\s*month|monthly|\/\s*month|p\.?\s?m\.?\b|month)\b/i.test(text)) return "month";
    if (/\b(per\s*annum|p\.?\s?a\.?\b|annual|annually|yearly|per\s*year|\/\s*year|lpa|ctc)\b/i.test(text)) return "year";
    return "";
  }
  function currencyAsked(text) {
    const t = String(text || "");
    const code = t.match(/\b([A-Z]{3})\b/);
    if (code && CODES.has(code[1])) return code[1];
    for (const [re, cur] of MARKS) {
      if (!re.test(t)) continue;
      return cur === "USD" && !/\bus\$|\busd\b|\bus dollars?\b/i.test(t) ? "DOLLAR" : cur;
    }
    return "";
  }
  function unitAsked(text) {
    if (/\b(lpa|lakhs?|lacs?)\b/i.test(text)) return 1e5;
    if (/\bin\s*(thousands|k)\b|\('000\)|\bk\s*\)|\(k\)/i.test(text)) return 1e3;
    return 1;
  }
  function inPeriod(amount, from, to) {
    if (from === to) return amount;
    if (from === "year" && to === "month") return amount / 12;
    if (from === "month" && to === "year") return amount * 12;
    return null;
  }
  var round = (n) => Math.round(n * 100) / 100;
  function phrase(cur, amount, period) {
    let money;
    try {
      money = new Intl.NumberFormat(cur === "INR" ? "en-IN" : "en-US", {
        style: "currency",
        currency: cur,
        currencyDisplay: "narrowSymbol",
        maximumFractionDigits: amount % 1 ? 2 : 0
      }).format(amount);
    } catch (e) {
      money = `${cur} ${amount}`;
    }
    const per = period === "month" ? "per month" : period === "hour" ? "per hour" : "per year";
    if (cur === "INR" && period === "year" && amount >= 1e5) return `${money} ${per} (${round(amount / 1e5)} LPA)`;
    return `${money} ${per} (${cur})`;
  }
  function optionRange(label) {
    const t = String(label || "").replace(/(\d),(?=\d)/g, "$1");
    const lakhs = /\b(lpa|lakhs?|lacs?)\b/i.test(t);
    const nums = [];
    const re = /(\d+(?:\.\d+)?)\s*(k\b|m\b|mn\b|million\b|l\b|lpa\b|lakhs?\b|lacs?\b|cr\b|crores?\b)?/gi;
    let m;
    while (m = re.exec(t)) {
      let v = scaled(+m[1], m[2]);
      if (!m[2] && lakhs && +m[1] < 1e3) v = +m[1] * 1e5;
      nums.push(v);
    }
    if (!nums.length) return null;
    if (/\b(under|below|less than|up to|upto|<)\b|^</i.test(t)) return [0, nums[0]];
    if (/\b(above|over|more than|greater than|and above|or more)\b|\+\s*$|>/i.test(t)) return [nums[0], Infinity];
    if (nums.length >= 2) return [Math.min(nums[0], nums[1]), Math.max(nums[0], nums[1])];
    return null;
  }
  function salaryForField(stored, row) {
    const s = parseSalary(stored);
    if (!s || !s.cur) return null;
    const label = String(row && row.label || "");
    const hints = row && row.hints || {};
    const options = (row && row.options || []).map((o) => typeof o === "string" ? o : o && o.label || "").filter(Boolean);
    const context = `${label} ${hints.placeholder || ""}`;
    let asked = currencyAsked(context);
    if (!asked && options.length) {
      const seen = new Set(options.map(currencyAsked).filter(Boolean));
      if (seen.size === 1) asked = [...seen][0];
    }
    if (asked && asked !== s.cur && !(asked === "DOLLAR" && DOLLARS.has(s.cur))) {
      const shown = asked === "DOLLAR" ? "dollars" : asked;
      return { ask: `this form asks in ${shown}; your salary is saved in ${s.cur} \u2014 type it here` };
    }
    const wanted = periodAsked(`${context} ${options.join(" ")}`) || (s.period === "hour" ? "hour" : "year");
    const amount = inPeriod(s.amount, s.period, wanted);
    if (amount === null) {
      return { ask: `this form asks ${wanted === "hour" ? "per hour" : "per " + wanted}; your salary is saved per ${s.period} \u2014 type it here` };
    }
    if (options.length) {
      const ranges = options.map((o) => ({ o, r: optionRange(o) })).filter((x) => x.r);
      if (ranges.length < 2) return null;
      const hit = ranges.find((x) => amount >= x.r[0] && amount < x.r[1]) || ranges.find((x) => amount === x.r[1]);
      return hit ? { value: hit.o } : { ask: "none of the ranges here fit your saved salary \u2014 choose your answer" };
    }
    const unit = unitAsked(context);
    const bare = String(round(amount / unit));
    const numeric = hints.type === "number" || hints.inputmode === "numeric" || hints.inputmode === "decimal" || hints.pattern && /\\d|\[0-9\]/.test(hints.pattern);
    if (numeric || asked || unit !== 1) return { value: bare };
    return { value: phrase(s.cur, round(amount), wanted) };
  }

  // src/autofill/plan.js
  var AUTOFILL_MIN = 0.8;
  var SUGGEST_MIN = 0.5;
  var PROSE_LENGTH = 180;
  var PROSE_KEYS = /* @__PURE__ */ new Set(["cover_letter", "why_do_you_want_this_role"]);
  var FILL = "fill";
  var SUGGEST = "suggest";
  var ASK = "ask";
  var PROFILE = "profile";
  var DOCUMENT = "document";
  var SKIP = "skip";
  function decide(rows, ctx, server, state2) {
    const baseBank = ctx && ctx.answerBank || {};
    const employer = String(ctx && ctx.jobCompany || "");
    const answered = server && server.answers || {};
    const registry2 = state2 && state2.registry || {};
    const userEdited = new Set(state2 && state2.userEdited || []);
    return (rows || []).map((row, position) => {
      const d = base(row);
      d.employer = employer;
      const bank = row.block ? Object.assign({}, baseBank, blockBank(row.block)) : baseBank;
      if (row.block) d.block = row.block.heading;
      if (userEdited.has(row.key)) {
        return done(d, SKIP, "", "", 0, "you edited this");
      }
      if (row.key && registry2[row.key] !== void 0 && row.filled && !row.invalid) {
        return done(d, SKIP, registry2[row.key], "profile", 1, "already filled");
      }
      if (!row.readable) {
        return done(d, SKIP, "", "", 0, "could not read this field");
      }
      if (row.afterFollowUp) {
        d.noServer = true;
        return done(d, SKIP, "", "", 0, "only needed if you answered Yes above");
      }
      if (looksLikeOpaqueId(row.label)) {
        d.noServer = true;
        return row.required ? done(d, ASK, "", "", 0, "we couldn't read this question \u2014 please answer it") : done(d, SKIP, "", "", 0, "we couldn't read this question");
      }
      if (labelIsOwnOption(row)) {
        d.noServer = true;
        return row.required ? done(d, ASK, "", "", 0, "we couldn't read this question \u2014 please answer it") : done(d, SKIP, "", "", 0, "we couldn't read this question");
      }
      if (isNeverFill(row.label)) {
        return done(d, SKIP, "", "", 0, "we never fill this kind of field");
      }
      if (row.kind === "file" || row.documentSlot) {
        if (row.filled) return done(d, SKIP, "", "", 0, "already has a file");
        const slot = row.documentSlot;
        const have = slot === "cover_letter" ? ctx && ctx.hasCoverLetter : slot === "resume" ? ctx && ctx.hasResume : false;
        d.slot = slot;
        return have ? done(d, DOCUMENT, "", "profile", 0.95, "") : done(
          d,
          ASK,
          "",
          "",
          0,
          slot ? "attach this yourself" : "we could not tell which file this wants"
        );
      }
      const additiveSkills = row.multiPrompt && (matchFieldKey(row.label) || {}).key === "top_skills";
      const ownEntry = row.filledByForm ? entryAnswer(row, ctx) : null;
      const sameText2 = (a, b) => String(a || "").replace(/\s+/g, " ").trim().toLowerCase() === String(b || "").replace(/\s+/g, " ").trim().toLowerCase();
      const replaceFormRead = !!(ownEntry && ownEntry.value && row.kind !== "checkbox" && !sameText2(ownEntry.value, row.value));
      if (row.filled && !row.invalid && !additiveSkills && !replaceFormRead) {
        return done(d, SKIP, row.value, "", 0, "already filled in");
      }
      if (ctx && ctx.agentRun && row.kind === "checkbox" && isMarketingOptIn(row)) {
        d.noServer = true;
        return done(d, SKIP, "", "", 0, "a marketing opt-in \u2014 the agent leaves these unticked");
      }
      const namedField = entryAnswer(row, ctx) || leverSignatureDate(row, rows, bank) || highSchoolAnswer(row, ctx);
      if (namedField && namedField.unlisted) {
        d.block = namedField.entryText || d.block;
        const fromServer2 = answered[String(row.serverIndex != null ? row.serverIndex : position)];
        const picked = fromServer2 && String(fromServer2.value || "").trim() ? coerce(fromServer2.value, row) : null;
        if (picked !== null) {
          const confidence = Number(fromServer2.confidence) || 0;
          return done(
            d,
            confidence >= AUTOFILL_MIN ? FILL : confidence >= SUGGEST_MIN ? SUGGEST : ASK,
            picked,
            fromServer2.source || "ai",
            confidence,
            `chosen from this list for ${namedField.entryText || "this entry"} \u2014 check it`
          );
        }
        const why = `your \u201C${truncate(namedField.unlisted, 40)}\u201D isn't one of this list's options \u2014 choose one`;
        if (row.required) return done(d, ASK, "", "", 0, why);
        d.askable = true;
        return done(d, SKIP, "", "", 0, why);
      }
      if (namedField) {
        d.noServer = true;
        if (namedField.readFirst) d.readFirst = namedField.readFirst;
        if (namedField.ask) return done(d, row.required ? ASK : SKIP, "", "", 0, namedField.ask);
        return namedField.skip ? done(d, SKIP, "", "", 0, namedField.skip) : done(
          d,
          FILL,
          namedField.value,
          "profile",
          0.95,
          replaceFormRead ? `from your profile \u2014 the form had read "${truncate(row.value, 40)}" from your resume` : ""
        );
      }
      if (row.block) {
        const b = blockFieldAnswer(row, row.block);
        if (b && b.value) return done(d, FILL, b.value, "profile", 0.95, b.reason);
        if (b) {
          d.noServer = true;
          return row.required ? done(d, ASK, "", "", 0, b.reason) : done(d, SKIP, "", "", 0, b.reason);
        }
      }
      const prior = previousEmployerAnswer(row, ctx, bank);
      if (prior) {
        if (prior.ask) return done(d, ASK, "", "", 0, prior.ask);
        if (prior.readFirst) d.readFirst = prior.readFirst;
        return done(d, FILL, prior.value, "profile", 0.9, prior.reason);
      }
      const level = educationLevelAnswer(row, ctx, bank);
      if (level) return done(d, FILL, level.value, "profile", 0.9, level.reason);
      const outside = outsideEmploymentAnswer(row);
      if (outside !== null) {
        return done(d, FILL, outside, "profile", 0.9, "no outside work or conflict of interest \u2014 always No");
      }
      const willing = willingToWorkThereAnswer(row);
      if (willing !== null) {
        return done(d, FILL, willing, "profile", 0.9, "open to relocating / working on-site \u2014 always Yes");
      }
      const standing = standingNoAnswer(row);
      if (standing) return done(d, FILL, standing.value, "profile", 0.9, standing.reason);
      const consent = dataConsentAnswer(row);
      if (consent) {
        d.noServer = true;
        return consent.ask ? done(d, ASK, "", "", 0, consent.ask) : done(d, FILL, consent.value, "profile", 0.9, "you consent to these questions \u2014 always Yes");
      }
      const screening = backgroundScreeningAnswer(row);
      if (screening) {
        d.noServer = true;
        return done(d, FILL, screening, "profile", 0.9, "you agree to background checks \u2014 always Yes");
      }
      if ((row.kind === "text" || row.kind === "textarea") && SIGNATURE_RE.test(String(row.label || ""))) {
        const name = String(bank.full_name || [bank.first_name, bank.last_name].filter(Boolean).join(" ")).trim();
        if (name) return done(d, FILL, name, "profile", 0.95, "your typed signature \u2014 your full name");
      }
      const asFormed = sfEducationAnswer(row, ctx && ctx.sfEducation);
      if (asFormed) {
        const value = coerce(asFormed, Object.assign({}, row, { candidateKey: "" }));
        if (value !== null) return done(d, FILL, value, "profile", 0.95, "as in your Formal Education section");
      }
      const category = classifySensitive(row.label, employer);
      if (category) {
        d.sensitive = category;
        const entry2 = matchSensitiveKey(row.label, category);
        let stored = entry2 ? bank[entry2.key] : "";
        if (entry2 && entry2.key === "authorized_to_work_in_country") stored = "Yes";
        if (entry2 && entry2.key === "country_of_birth") {
          const raw = String(stored || bank.nationality || "").trim();
          stored = countryOf(raw) || raw;
          if (countryOf(raw)) d.candidates = countryShapes(countryOf(raw));
        }
        const year = birthYearAnswer(row, category, bank);
        if (year && year.ask) return done(d, row.required ? ASK : SKIP, "", "", 0, year.ask);
        if (year) {
          const value2 = coerce(year.value, Object.assign({}, row, { candidateKey: "" }));
          if (value2 !== null) return done(d, FILL, value2, "profile", 0.95, year.reason);
        }
        const savedDemographic = () => {
          if (category !== "demographic") return null;
          const saved = savedValue(savedEntry(row.label, ctx && ctx.savedSensitive), row);
          if (!saved) return null;
          if (saved.aside) {
            d.setAside = saved.aside;
            return null;
          }
          if (saved.readFirst) d.readFirst = saved.readFirst;
          d.savedFrom = saved.savedFrom;
          return done(d, FILL, saved.value, "saved_answer", 0.9, "your saved answer to this question");
        };
        if (category === "criminal") {
          const crime = criminalHistoryAnswer(row);
          if (crime.value) return done(d, FILL, crime.value, "profile", 0.95, crime.reason);
        }
        if (STORABLE_SENSITIVE.has(category) && category !== "demographic") {
          const saved = savedValue(savedEntry(row.label, ctx && ctx.savedSensitive), row);
          if (saved && saved.aside) d.setAside = saved.aside;
          else if (saved) {
            if (saved.readFirst) d.readFirst = saved.readFirst;
            d.savedFrom = saved.savedFrom;
            return done(d, FILL, saved.value, "saved_answer", 0.9, "your saved answer to this question");
          }
        }
        if (category === "government_official" || category === "criminal") {
          const g = category === "criminal" ? criminalHistoryAnswer(row) : governmentOfficialAnswer(row, bank);
          if (g.followUp) {
            return row.required ? done(d, ASK, "", "", 0, "only needed for some answers to the question above") : done(d, SKIP, "", "", 0, "only needed if you answered Yes above");
          }
          if (g.profile) return done(d, ASK, "", "", 0, `${g.profile}, or choose your answer here`);
          if (g.ask) return done(d, ASK, "", "", 0, g.ask);
          return done(d, FILL, g.value, "profile", 0.95, g.reason);
        }
        if (category === "citizenship") {
          const c = citizenshipAnswer(row, bank, entry2, ctx && ctx.jobCountry);
          if (c && c.ask) return done(d, ASK, "", "", 0, c.ask);
          if (c) {
            if (c.candidates && c.candidates.length > 1) d.candidates = c.candidates;
            if (c.drill) d.drill = c.drill;
            if (c.readFirst) d.readFirst = c.readFirst;
            if (row.value && looksLikeDecline(c.value) && !looksLikeDecline(row.value)) {
              return done(d, SKIP, row.value, "", 0, "keeping the answer already there");
            }
            return done(d, FILL, c.value, "profile", 0.95, c.reason || "");
          }
        }
        if (!stored) {
          const fromSaved = savedDemographic();
          if (fromSaved) return fromSaved;
          if (entry2 && entry2.key === "current_salary") {
            return done(d, ASK, "", "", 0, "add your current salary to your profile, or type it here");
          }
          const onProfile = PROFILE_CATEGORIES.has(category) && (category !== "demographic" && category !== "birth" && category !== "salary" || !!entry2) || !!(entry2 && entry2.sensitive);
          if (onProfile) return done(d, PROFILE, "", "", 0, profileHint(category, entry2));
          return done(d, ASK, "", "", 0, category === "salary" ? "we don't store your current salary \u2014 type it here" : "we never guess this \u2014 choose your answer");
        }
        let key = entry2 ? entry2.key : "";
        let answer = stored;
        if (key === "expected_salary" || key === "current_salary") {
          const shaped = salaryForField(stored, row);
          if (shaped && shaped.ask) return done(d, ASK, "", "", 0, shaped.ask);
          if (shaped) answer = shaped.value;
        }
        if (key === "race_ethnicity" && isHispanicYesNoQuestion(row.label)) {
          const yesNo = hispanicYesNo(stored);
          if (yesNo === null) {
            return done(d, ASK, "", "", 0, `your stored answer (${stored}) doesn't say \u2014 choose your answer`);
          }
          if (yesNo) {
            key = "hispanic_latino";
            answer = yesNo;
          }
        }
        if (key === "lgbtq_identity" && !looksLikeDecline(stored)) {
          const sig = questionSignature(row.label);
          const orientation = /\borientation\b/.test(sig);
          if (orientation || /\btransgender\b/.test(sig)) {
            if (!/^no\b/i.test(String(stored).trim())) {
              const fromSaved = savedDemographic();
              if (fromSaved) return fromSaved;
              return done(d, ASK, "", "", 0, `your LGBTQ+ answer (${stored}) doesn't say \u2014 choose your answer`);
            }
            if (orientation) {
              key = "sexual_orientation";
              answer = "Heterosexual";
            }
          }
        }
        const shapes = candidatesFor(key, answer, bank);
        if (shapes.length > 1) d.candidates = shapes;
        if (READ_FIRST_KEYS.has(key) || key === "hispanic_latino") d.readFirst = { key, stored: answer };
        const sponsorship = key === "authorized_to_work_in_country" ? "No" : void 0;
        const own = countryOf(bank.nationality || "");
        const citizenHere = key === "authorized_to_work_in_country" && own && ctx && ctx.jobCountry ? own === ctx.jobCountry : void 0;
        if (sponsorship !== void 0) d.readFirst = { key, stored: answer, sponsorship, citizenHere };
        const value = coerce(answer, Object.assign(
          {},
          row,
          { candidates: shapes, candidateKey: key, sponsorship, citizenHere }
        ));
        if (value === null) {
          const fromSaved = savedDemographic();
          if (fromSaved) return fromSaved;
          return done(d, ASK, "", "", 0, `none of the options match your stored answer (${stored})`);
        }
        if (row.value && looksLikeDecline(value) && !looksLikeDecline(row.value)) {
          return done(d, SKIP, row.value, "", 0, "keeping the answer already there");
        }
        if (citizenHere === false) {
          return done(
            d,
            SUGGEST,
            value,
            "profile",
            0.95,
            `always Yes \u2014 this job is in ${ctx.jobCountry}, so check this before you submit`
          );
        }
        return done(d, FILL, value, "profile", 0.95, "");
      }
      if (isConditionalFollowUp(row.label)) {
        d.noServer = true;
        return row.required ? done(d, ASK, "", "", 0, "only needed for some answers to the question above") : done(d, SKIP, "", "", 0, "only needed if you answered Yes above");
      }
      if (isMotivationQuestion(row.label, row.kind)) {
        d.compose = true;
        const written = answered[String(row.serverIndex != null ? row.serverIndex : position)];
        const text = written ? String(written.value || "").trim() : "";
        if (text) {
          return done(
            d,
            SUGGEST,
            text,
            written.source || "ai_written",
            Number(written.confidence) || 0.55,
            "written for this job \u2014 read it before you submit"
          );
        }
        d.askable = true;
        return row.required ? done(d, ASK, "", "", 0, "needs an answer written for this job") : done(d, SKIP, "", "", 0, "optional \u2014 no answer written yet");
      }
      if (row.kind === "checkbox" && looksLikeTermsAgreement(row.label) && !isMarketingOptIn(row) && bank.accepts_employer_terms_and_privacy_policy === "Yes") {
        const value = coerce("yes", row);
        if (value !== null) {
          return done(d, FILL, value, "profile", 0.95, "you allowed agreeing to employers' terms");
        }
      }
      if (ctx && ctx.agentRun && row.kind === "checkbox" && row.required && looksLikeTermsAgreement(row.label) && !ATTESTS_RE.test(String(row.label || ""))) {
        const value = coerce("yes", row);
        if (value !== null) return done(d, FILL, value, "profile", 0.9, "required to continue \u2014 ticked by the agent");
      }
      const ageAnswer = adultAgeAnswer(row.label);
      if (ageAnswer) {
        const value = coerce(ageAnswer, row);
        if (value !== null) {
          return done(d, FILL, value, "standard", 0.95, "");
        }
      }
      let entry = matchFieldKey(row.label);
      if (entry && entry.key === "name_title" && !hasHonorificOptions(row.options)) entry = null;
      if (entry && entry.key === "preferred_work_location") {
        return row.required ? done(d, ASK, "", "", 0, "which locations you would like to work in") : done(d, SKIP, "", "", 0, "optional \u2014 your work-location preference");
      }
      const storedValue = entry ? bankValue(entry.key, bank) : "";
      if (entry && storedValue) {
        const raw = entry.key === "middle_name" && /\binitial\b/i.test(row.label) ? String(storedValue).trim().charAt(0).toUpperCase() : storedValue;
        const shapes = candidatesFor(entry.key, raw, bank);
        d.candidates = shapes.length > 1 ? shapes : [];
        const homeCity = String((bank || {}).address_city || "").trim();
        if ((entry.key === "location" || entry.key === "address_city") && homeCity) d.place = { city: homeCity };
        if (entry.key === "degree" && (row.kind === "combobox" || row.kind === "select")) {
          d.readFirst = { key: "degree", stored: raw };
        }
        if (entry.key === "years_of_experience" && row.kind === "combobox") {
          d.readFirst = { key: "years_of_experience", stored: raw, label: row.label };
        }
        if (entry.key === "top_skills" && row.multiPrompt) {
          const skills = splitSkills(raw);
          if (skills.length) {
            d.multiValues = skills;
            return done(d, FILL, skills.join(", "), "profile", 0.95, "");
          }
        }
        if (entry.key === "how_did_you_hear_about_us" && row.kind === "combobox") {
          d.hierarchy = { leaf: HEARD_VIA, parents: HEARD_VIA_PARENTS, fallback: HEARD_VIA_FALLBACK };
        }
        const value = coerce(raw, Object.assign(
          {},
          row,
          { candidates: shapes, candidateKey: entry.key }
        ));
        if (value !== null) {
          const action = isProse(entry.key, value) ? SUGGEST : FILL;
          return done(d, action, value, "profile", 0.95, "");
        }
        if (entry.key === "how_did_you_hear_about_us") {
          return done(d, ASK, "", "", 0, "no LinkedIn or External Agency option here \u2014 choose your answer");
        }
        const other = row.options && row.options.length ? findOtherOption(row.options) : null;
        if (other) {
          return done(
            d,
            SUGGEST,
            other,
            "profile",
            0.5,
            `"${truncate(String(raw), 40)}" isn't offered here; chose "${other}"`
          );
        }
      }
      if (entry && !storedValue && !PROSE_KEYS.has(entry.key)) {
        d.knownEmpty = true;
        d.profileKey = entry.key;
        const recalled = answered[String(row.serverIndex != null ? row.serverIndex : position)];
        if (recalled && recalled.source === "saved_answer" && String(recalled.value || "").trim()) {
          const value = coerce(recalled.value, row);
          if (value !== null) {
            savedFromServer(d, row, recalled);
            return done(
              d,
              Number(recalled.confidence) >= AUTOFILL_MIN ? FILL : SUGGEST,
              value,
              "saved_answer",
              Number(recalled.confidence) || 0,
              recalled.matchedQuestion ? `from your answer to "${truncate(recalled.matchedQuestion, 60)}"` : ""
            );
          }
        }
        return row.required ? done(d, ASK, "", "", 0, "not in your profile") : done(d, SKIP, "", "", 0, "not in your profile");
      }
      const fromServer = answered[String(row.serverIndex != null ? row.serverIndex : position)];
      if (fromServer && String(fromServer.value || "").trim()) {
        const value = coerce(fromServer.value, row);
        if (value !== null) {
          const confidence = Number(fromServer.confidence) || 0;
          const prose = isProse("", value);
          const action = confidence >= AUTOFILL_MIN && !prose ? FILL : confidence >= SUGGEST_MIN ? SUGGEST : ASK;
          savedFromServer(d, row, fromServer);
          return done(
            d,
            action,
            value,
            fromServer.source || "ai",
            confidence,
            fromServer.matchedQuestion ? `from your answer to "${truncate(fromServer.matchedQuestion, 60)}"` : ""
          );
        }
      }
      if (row.required) {
        return done(d, ASK, "", "", 0, "we have no answer for this on file");
      }
      const choice = row.kind === "select" || row.kind === "combobox" || row.kind === "radio" || row.kind === "checkbox" || row.kind === "choice";
      d.askable = looksLikeConsent(row.label) || choice || !!entry;
      return done(d, SKIP, "", "", 0, "optional, and we have no answer for it");
    });
  }
  var CONSENT_RE = new RegExp([
    /\bconsent\b|\bi agree\b|\bagree to\b|\baccept\b|\backnowledge\b/.source,
    /\bprivacy (policy|notice)\b|\bterms\b|\bgdpr\b/.source,
    /\bopt[ -]?in\b|\bsubscribe\b|\bmarketing\b|\bpromotional\b/.source,
    /\bupdates about\b|\btalent (pool|community|network)\b|\bfuture (roles|openings|opportunities)\b/.source,
    /\bcontact me\b|\bkeep me\b|\bnotify me\b/.source
  ].join("|"), "i");
  function looksLikeConsent(label) {
    return CONSENT_RE.test(String(label == null ? "" : label));
  }
  var TERMS_RE = /\bterms\b|\bprivacy (policy|notice|statement)\b|\bi agree\b|\bagree to\b|\bi accept\b|\baccept (the|our|these)\b|\backnowledge\b|\bi certify\b|\bcertify that\b|\battest\b|\bi have read\b|\bread and (understood|understand|agree|accept|consent)\b|\bconsent to the (above|terms|foregoing|following)\b/i;
  var ATTESTS_RE = /certif|attest|\btrue\b|\baccura|\bcorrect\b|\bcomplete and\b|\bfalsif|\bmisrepresent/i;
  var OPT_IN_RE = /\bmarketing\b|\bpromotional\b|\bnewsletter\b|\bsubscribe\b|\btext messages?\b|\bsms\b|\bwhatsapp\b|\bupdates about\b|\btalent (pool|community|network)\b|\bfuture (roles|openings|opportunities)\b|\bjob alerts?\b|\bcontact me\b|\bkeep me\b|\bnotify me\b/i;
  var ADULT_RE = /\b(at least|over|above|older than|minimum age of|aged?)\s*(the age of\s*)?(18|eighteen|16|sixteen)\b|\b(18|eighteen|16|sixteen)\s*(years?\s*(of age|old)?|\+)?\s*(or|and)\s*(older|over|above)\b|\b(18|eighteen)\s*\+|\blegal (working )?age\b|\bage of majority\b/i;
  var MINOR_RE = /\b(under|younger than|below)\s*(the age of\s*)?(18|eighteen|16|sixteen)\b/i;
  function adultAgeAnswer(label) {
    const t = String(label == null ? "" : label);
    if (MINOR_RE.test(t)) return "no";
    if (ADULT_RE.test(t)) return "yes";
    return "";
  }
  function looksLikeTermsAgreement(label) {
    const t = String(label == null ? "" : label);
    return TERMS_RE.test(t) && !OPT_IN_RE.test(t);
  }
  var BARE_AGREE_RE = /^[\s*]*(yes|i agree|agree|i accept|accept|i consent|consent|i do|ok(ay)?)[\s.!*]*$/i;
  var MARKETING_ABOVE_RE = new RegExp(`${OPT_IN_RE.source}|\\bcompany news\\b`, "i");
  var ABOVE_MIN_CHARS = 20;
  var ABOVE_MAX_CHARS = 300;
  function textAbove(el) {
    let node = el;
    for (let depth = 0; node && node.parentElement && depth < 5; depth++) {
      let prev = node.previousElementSibling;
      for (let hops = 0; prev && hops < 2; hops++, prev = prev.previousElementSibling) {
        try {
          if (prev.querySelector('input[type="checkbox"], input[type="radio"]')) return "";
        } catch (_) {
          return "";
        }
        const t = String(prev.textContent || "").replace(/\s+/g, " ").trim();
        if (t.length >= ABOVE_MIN_CHARS) return t.slice(0, ABOVE_MAX_CHARS);
      }
      node = node.parentElement;
    }
    return "";
  }
  function isMarketingOptIn(row) {
    const label = String(row && row.label || "");
    if (OPT_IN_RE.test(label)) return true;
    return BARE_AGREE_RE.test(label) && !!(row && row.el) && MARKETING_ABOVE_RE.test(textAbove(row.el));
  }
  function base(row) {
    return {
      key: row.key,
      row,
      label: row.label,
      kind: row.kind,
      required: !!row.required,
      options: row.options || [],
      sensitive: null,
      slot: null,
      // Shapes the answer may take, best first. One entry for an ordinary field;
      // several for the ones whose label does not say what the box wants.
      candidates: []
    };
  }
  var fieldName = (row) => row && row.el && row.el.getAttribute && row.el.getAttribute("name") || "";
  function labelIsOwnOption(row) {
    if (row.kind !== "radio" && row.kind !== "checkbox" || (row.options || []).length < 2) return false;
    const same = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
    const label = same(row.label);
    return !!label && row.options.some((o) => same(typeof o === "string" ? o : o && o.label) === label);
  }
  function leverSignatureDate(row, rows, bank) {
    if (fieldName(row) !== "eeo[disabilitySignatureDate]") return null;
    const status = (rows || []).find((r) => fieldName(r) === "eeo[disability]");
    const answered = status && status.filled || String(bank && bank.disability_status || "").trim();
    if (!answered) return { skip: "only needed once Disability status is answered" };
    const value = formatDateForField(todayIso(), row.hints);
    return value ? { value } : { skip: "we could not shape the date for this form" };
  }
  var HIGH_SCHOOL_RE = /\b(high|secondary|senior secondary|higher secondary)\s+school\b|\bhigher secondary\b|\bsenior secondary\b/i;
  function highSchoolAnswer(row, ctx) {
    if (row.kind === "radio" || row.kind === "checkbox" || !HIGH_SCHOOL_RE.test(row.label || "")) return null;
    const key = (matchFieldKey(row.label) || {}).key;
    if (key !== "university" && key !== "graduation_date") return null;
    const schools = ctx && ctx.facts && ctx.facts.educationEntries || [];
    const school = schools.find((s) => (degreeEntry(s && s.degree) || {}).level === "high school");
    const wanted = school && (key === "university" ? school.school : isoYear(school.to).slice(0, 4));
    if (!wanted) return { ask: "your profile has no high school for this \u2014 add it, or answer here" };
    const value = coerce(wanted, Object.assign({}, row, { candidateKey: "", candidates: [] }));
    return value === null ? { ask: `this list doesn't offer your answer (${wanted})` } : { value };
  }
  var KEKA_FIELD_RE = /^(Experience|Education)Details\[(\d+)\]\.(\w+)$/;
  var MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December"
  ];
  function spokenDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    return m ? `${Number(m[3])} ${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}` : "";
  }
  function kekaEntryAnswer(row, ctx) {
    const m = KEKA_FIELD_RE.exec(fieldName(row));
    if (!m) return null;
    const facts = ctx && ctx.facts || {};
    const entry = ((m[1] === "Experience" ? facts.workExperience : facts.educationEntries) || [])[Number(m[2])];
    if (!entry) return null;
    const date = (iso) => iso ? { value: spokenDate(iso) } : null;
    const own = (v, what) => String(v || "").trim() ? { value: String(v).trim() } : { skip: `no ${what} saved for this entry` };
    if (m[1] === "Experience") {
      if (m[3] === "isCurrentlyWorking") return entry.current ? { value: "Yes" } : { skip: "not your current job" };
      if (m[3] === "dateOfJoining") return date(isoMonth(entry.from));
      if (m[3] === "dateOfRelieving") return entry.current ? { skip: "your current job" } : date(isoMonth(entry.to));
      if (/company|employer|organi[sz]ation/i.test(m[3])) return own(entry.company, "company");
      if (/title|designation|role|position/i.test(m[3])) return own(entry.title, "job title");
      if (/location|city/i.test(m[3])) return own(entry.location, "location");
      return null;
    }
    if (/institut|college|school|university/i.test(m[3])) return own(entry.school, "school");
    if (m[3] === "degree") return entry.degree ? { value: entry.degree } : null;
    if (m[3] === "dateOfJoining") return date(isoYear(entry.from));
    if (m[3] === "dateOfCompletion") return date(isoYear(entry.to));
    return null;
  }
  var PHENOM_ENTRY_RE = /^(experience|education)Data\[(\d+)\]\.([\w.]+)$/;
  var monthSlashYear = (iso) => /^(\d{4})-(\d{2})/.test(iso || "") ? `${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "";
  function phenomEntryAnswer(row, ctx) {
    const m = PHENOM_ENTRY_RE.exec(row && row.el && row.el.id || "");
    if (!m) return null;
    const facts = ctx && ctx.facts || {};
    const exp = m[1] === "experience";
    const entry = ((exp ? facts.workExperience : facts.educationEntries) || [])[Number(m[2])];
    if (!entry) return null;
    const part = m[3].toLowerCase();
    const own = (v, what) => {
      if (String(v || "").trim()) return { value: String(v).trim() };
      const why = `no ${what} saved for this entry \u2014 add it in your profile, or fill it in here`;
      return row.required ? { ask: why } : { skip: why };
    };
    const date = (iso, what) => own(monthSlashYear(iso), what);
    if (exp) {
      if (/currentlywork/.test(part)) return entry.current ? { value: "Yes" } : { skip: "not your current job" };
      if (/startdate/.test(part)) return date(isoMonth(entry.from), "start date");
      if (/enddate/.test(part)) return entry.current ? { skip: "your current job" } : date(isoMonth(entry.to), "end date");
      if (/company|employer/.test(part)) return own(entry.company, "company");
      if (/title|designation|position/.test(part)) return own(entry.title, "job title");
      if (/location|city/.test(part)) return own(entry.location, "location");
      return null;
    }
    if (/startdate/.test(part)) return date(isoYear(entry.from), "start date");
    if (/enddate/.test(part)) return date(isoYear(entry.to), "end date");
    if (/school|institution|university|college/.test(part)) return own(entry.school, "school");
    if (/fieldofstudy|major|discipline/.test(part)) return own(entry.field, "field of study");
    if (/degree/.test(part)) return own(entry.degree, "degree");
    return null;
  }
  function entryAnswer(row, ctx) {
    const a = kekaEntryAnswer(row, ctx) || phenomEntryAnswer(row, ctx);
    return a && a.value && (row.kind === "select" || row.kind === "combobox") ? entryListAnswer(a.value, row, ctx) : a;
  }
  function entryRef(row, ctx) {
    const facts = ctx && ctx.facts || {};
    const keka = KEKA_FIELD_RE.exec(fieldName(row));
    const phenom = keka ? null : PHENOM_ENTRY_RE.exec(row && row.el && row.el.id || "");
    const m = keka || phenom;
    if (!m) return null;
    const education = /^education$/i.test(m[1]);
    const entry = ((education ? facts.educationEntries : facts.workExperience) || [])[Number(m[2])] || {};
    const part = m[3].toLowerCase();
    const key = !education ? "" : /degree/.test(part) ? "degree" : /fieldofstudy|major|discipline/.test(part) ? "major" : "";
    const entryText = (education ? [entry.school, entry.degree, entry.field] : [entry.title, entry.company]).filter(Boolean).join(" \xB7 ");
    return { key, entryText };
  }
  function entryListAnswer(value, row, ctx) {
    const ref = entryRef(row, ctx) || { key: "", entryText: "" };
    const options = row.options || [];
    if (!options.length) {
      return ref.key === "degree" ? { value, readFirst: { key: "degree", stored: value } } : { value };
    }
    const picked = coerce(value, Object.assign({}, row, {
      candidateKey: ref.key,
      candidates: ref.key ? candidatesFor(ref.key, value, {}) : []
    }));
    return picked !== null ? { value: picked } : { unlisted: value, entryText: ref.entryText };
  }
  function done(d, action, value, source, confidence, reason) {
    d.action = action;
    d.value = value == null ? "" : String(value);
    d.source = source || "";
    d.confidence = confidence || 0;
    d.reason = reason || "";
    return d;
  }
  function isProse(key, value) {
    return PROSE_KEYS.has(key) || String(value).length > PROSE_LENGTH;
  }
  function truncate(s, n) {
    const t = String(s || "");
    return t.length <= n ? t : `${t.slice(0, n - 1)}\u2026`;
  }
  var PROFILE_CATEGORIES = /* @__PURE__ */ new Set(["work_authorization", "sponsorship", "salary", "demographic", "birth"]);
  function profileHint(category, entry) {
    if (entry && entry.key === "nationality") return "add your country of citizenship to your profile";
    if (category === "citizenship") return "add your country of citizenship to your profile";
    if (entry && entry.key === "citizenship_status") return "add your citizenship status to your profile";
    switch (category) {
      case "work_authorization":
        return "add your work authorization to your profile";
      case "sponsorship":
        return "add your sponsorship answer to your profile";
      case "salary":
        return "add your salary expectation to your profile";
      case "demographic":
        return "set your voluntary disclosures in your profile";
      case "birth":
        return "add your date / place of birth to your profile";
      default:
        return "";
    }
  }
  var LOCATION_KEYS = /* @__PURE__ */ new Set(["location", "address_city", "address_state", "address_country"]);
  var DEGREE_LEVELS = [
    {
      test: /\b(ph\.? ?d|doctorate|doctoral|d\.?phil)\b/i,
      // Level phrasings only. "Doctor of Philosophy" is a SPECIFIC degree and
      // reads as a near-match for "Doctor of Medicine (M.D.)", which it is not.
      shapes: ["Doctorate", "Doctoral Degree", "PhD"]
    },
    // "graduate" is master-level in US phrasing; \b keeps it out of
    // "undergraduate", which is the bachelor's row below. Every shape a level
    // offers must itself name that level, or the level guard has nothing to
    // check and a generic "Postgraduate Degree" drifts onto "Associate's Degree".
    {
      test: /\b(m\.? ?tech|m\.? ?sc|m\.? ?s|m\.? ?a|m\.? ?eng|mba|mca|m\.? ?com|master'?s?|post ?graduate|graduate)\b/i,
      shapes: ["Master's Degree", "Masters", "Master", "Postgraduate Degree", "Graduate Degree"]
    },
    {
      test: /\b(b\.? ?tech|b\.? ?e|b\.? ?sc|b\.? ?s|b\.? ?a|b\.? ?eng|bca|b\.? ?com|bachelor'?s?|under ?graduate)\b/i,
      shapes: ["Bachelor's Degree", "Bachelors", "Bachelor", "Undergraduate Degree", "Undergraduate"]
    },
    {
      test: /\bassociate'?s?\b/i,
      shapes: ["Associate's Degree", "Associates", "Associate"]
    },
    {
      test: /\b(high school|secondary school|higher secondary|12th|hsc)\b/i,
      shapes: ["High School", "High School Diploma", "Secondary School"]
    },
    // A diploma on its own is post-school (a polytechnic "Diploma in Mechanical
    // Engineering", a "Diploma in Fine Arts") — not a high-school qualification.
    // Listed after high school so "High School Diploma" still reads as that.
    // Before, any "diploma" was the high-school level, and a Diploma in Fine
    // Arts was entered on Oracle as "High School Diploma".
    {
      test: /\bdiploma\b/i,
      shapes: ["Diploma"]
    }
  ];
  var ETHNICITY_GROUPS = [
    // Ordered before the Asian row: "American Indian" and "Asian Indian" share a
    // word, and only the tribal-affiliation sense belongs here.
    {
      test: /\b(american indian|alaska(n)? native|native american|indigenous|first nations?|aboriginal)\b/i,
      shapes: [
        "American Indian or Alaska Native",
        "Indigenous / First Nations",
        "Indigenous",
        "First Nations",
        "Native American"
      ]
    },
    {
      test: /\b(native hawaiian|pacific islander)\b/i,
      shapes: [
        "Native Hawaiian or Other Pacific Islander",
        "Pacific Islander",
        "Native Hawaiian"
      ]
    },
    {
      test: /\b(south asian|east asian|southeast asian|asian|desi|chinese|japanese|korean|filipino|vietnamese|asian indian|indian subcontinent)\b/i,
      shapes: ["Asian", "Asian or Pacific Islander", "Asian (Not Hispanic or Latino)"]
    },
    // Before the Black row: "North African" contains "African", and checked
    // after it, "Middle Eastern or North African" was recorded as Black.
    {
      test: /\b(middle eastern|north african|arab|mena)\b/i,
      shapes: [
        "Middle Eastern or North African",
        "Middle Eastern / North African",
        "Middle Eastern",
        "MENA"
      ]
    },
    {
      test: /\b(black|african american|afro|african)\b/i,
      shapes: [
        "Black or African American",
        "Black or African",
        "Black",
        "African American",
        "Black (Not Hispanic or Latino)"
      ]
    },
    {
      test: /\b(hispanic|latino|latina|latinx|latin american)\b/i,
      shapes: ["Hispanic or Latino", "Hispanic / Latino", "Hispanic", "Latino"]
    },
    {
      test: /\b(white|caucasian|european)\b/i,
      shapes: [
        "White",
        "White / European",
        "Caucasian",
        "White (Not Hispanic or Latino)"
      ]
    },
    {
      test: /\b(two or more|multiracial|multi racial|mixed|biracial)\b/i,
      shapes: ["Two or More Races", "Multiracial", "Two or more races (Not Hispanic or Latino)"]
    }
  ];
  function eeoGuardFor(key, stored) {
    const want = eeoGroup(key, stored);
    return function eeoGuard(candidate, option) {
      return eeoOptionAllowed(key, want, option);
    };
  }
  function ethnicityGroup(text) {
    const t = String(text || "").replace(/\(\s*not hispanic or latino\s*\)/ig, " ");
    return ETHNICITY_GROUPS.findIndex((g) => g.test.test(t));
  }
  function isHispanicYesNoQuestion(label) {
    const text = String(label || "");
    return /\b(hispanic|latin[oax])\b/i.test(text) && !/\b(race|racial|ethnicity)\b/i.test(text);
  }
  function hispanicYesNo(stored) {
    if (looksLikeDecline(stored)) return "";
    const group = ethnicityGroup(stored);
    if (group < 0) return null;
    const shapes = ETHNICITY_GROUPS[group].shapes;
    if (shapes.includes("Hispanic or Latino")) return "Yes";
    if (shapes.includes("Two or More Races")) return null;
    return "No";
  }
  var HEARD_VIA = "LinkedIn";
  var HEARD_VIA_FALLBACK = "External Agency";
  var HEARD_VIA_PARENTS = [
    "Social Platform",
    "Social Media",
    "Professional Network",
    "Job Posting Sites",
    "Job Posting",
    "Job Portal",
    "Job Board",
    "Online Job Board",
    "Internet"
  ];
  var CITIZENSHIP_GROUPS = [
    // "…AND I am NOT a U.S. person" (Snowflake's export-control list) mentions
    // "citizen" earlier in the same option; read as the citizen row it was the
    // pick for a U.S. citizen. Any "not … person / citizen" is a "none".
    { name: "none", test: /\bnot (a |an )?(u\.? ?s\.?|united states)? ?(citizen|national|person)\b|\bnon[- ]?(u\.? ?s\.? )?citizen\b|\bforeign national\b|\bother\b|\bnone of (the )?above\b/i },
    { name: "daca", test: /\bdaca\b|\bdeferred action\b/i },
    { name: "asylee", test: /\basyl(ee|um)\b/i },
    { name: "refugee", test: /\brefugee\b/i },
    { name: "permanent_resident", test: /\bpermanent resident\b|\bgreen card\b/i },
    { name: "citizen", test: /\bcitizen\b|\bnational of the united states\b|\bu\.? ?s\.? national\b/i }
  ];
  function citizenshipGroup(text) {
    const g = CITIZENSHIP_GROUPS.find((group) => group.test.test(String(text || "")));
    return g ? g.name : "";
  }
  function citizenshipOption(stored, options) {
    const want = citizenshipGroup(stored);
    if (!want) return null;
    const same = (options || []).filter((o) => citizenshipGroup(o) === want);
    return same.length === 1 ? same[0] : null;
  }
  var US_CITIZEN = "U.S. citizen or national";
  var NOT_US = "Not a U.S. citizen or permanent resident";
  function usStatus(bank, country) {
    const explicit = String(bank && bank.citizenship_status || "").trim();
    if (explicit) return explicit;
    if (!country) return "";
    return country === "United States" ? US_CITIZEN : NOT_US;
  }
  var OTHER_THAN_RE = /\b(other than|besides|apart from|except(ing)?|excluding)\b/i;
  var BEYOND_CITIZEN_RE = /\bpermanent resident|\bgreen card\b|\bperson\b|\blawful|\bprotected individual\b|\brefugee\b|\basylee\b/i;
  var PLACEHOLDER_RE2 = /^(select|choose|please select|--|—|no selection$)/i;
  function isYesNoRow(row, labels) {
    const real2 = labels.filter((l) => l && !PLACEHOLDER_RE2.test(l.trim()));
    if (real2.length) return real2.every((l) => /^(yes|no)\b/i.test(l.trim()) || looksLikeDecline(l));
    return /^\s*(are|is|do|does|have|has|will|were)\b/i.test(row.label || "");
  }
  function visaEmployer(url, company) {
    const given = String(company || "");
    let host = "", path = "";
    try {
      const u = new URL(String(url || ""));
      host = u.hostname;
      path = u.pathname;
    } catch (e) {
    }
    const onVisa = /^visa\./i.test(host) || /\/recruiting\/visa(\/|$)/i.test(path) || /\bvisa\b/i.test(given);
    return onVisa ? "Visa" : given;
  }
  var JOB_COUNTRY_RE = /\bcountry\b[^?]*\b(apply|applying|this (role|job|position))\b/i;
  function jobCountryFromUrl(url) {
    let parsed = null;
    try {
      parsed = new URL(String(url || ""));
    } catch (e) {
      return "";
    }
    if (!/(^|\.)myworkday(jobs|site)\.com$/i.test(parsed.hostname)) return "";
    const parts = parsed.pathname.split("/").filter(Boolean);
    const at = parts.indexOf("job");
    if (at < 0 || !parts[at + 1] || !parts[at + 2] || /^apply$/i.test(parts[at + 2])) return "";
    let slug = parts[at + 1];
    try {
      slug = decodeURIComponent(slug);
    } catch (e) {
    }
    const words = slug.split("-").filter(Boolean);
    if (!words.length || words[words.length - 1].length < 3) return "";
    for (let n = Math.min(4, words.length); n >= 1; n--) {
      const country = countryOf(words.slice(-n).join(" "));
      if (!country) continue;
      if (country === "Georgia" || /^new$/i.test(words[words.length - n - 1] || "")) return "";
      return country;
    }
    return "";
  }
  function citizenshipAnswer(row, bank, entry, jobCountry2) {
    const country = countryOf(bank && bank.nationality || "");
    const labels = (row.options || []).map((o) => typeof o === "string" ? o : o && o.label || "").filter(Boolean);
    const asksJobCountry = JOB_COUNTRY_RE.test(row.label || "");
    const namedInQuestion = countryNamedIn(row.label);
    const named = namedInQuestion || asksJobCountry && jobCountry2 || "";
    if (named && isYesNoRow(row, labels)) {
      if (OTHER_THAN_RE.test(row.label || "")) {
        if (!country) return null;
        const other = country !== named;
        const value2 = coerce(other ? "Yes" : "No", Object.assign({}, row, { candidateKey: "" }));
        return value2 === null ? { ask: "none of the options say Yes or No" } : { value: value2, reason: other ? `your citizenship is ${country}` : `your profile lists one citizenship: ${country}` };
      }
      const explicitGroup = citizenshipGroup(bank && bank.citizenship_status || "");
      if (!country && !(named === "United States" && explicitGroup)) return null;
      let yes;
      if (!country) {
        yes = explicitGroup === "citizen" || BEYOND_CITIZEN_RE.test(row.label || "") && explicitGroup === "permanent_resident";
      } else if (named === country) {
        yes = true;
      } else if (BEYOND_CITIZEN_RE.test(row.label || "")) {
        const explicit = String(bank && bank.citizenship_status || "").trim();
        if (named !== "United States" || !explicit) {
          return { ask: `you're a citizen of ${country} \u2014 your profile doesn't say whether you hold residence there` };
        }
        const group = citizenshipGroup(explicit);
        yes = group === "citizen" || group === "permanent_resident" || (group === "refugee" || group === "asylee") && /\bperson\b|\bprotected individual\b/i.test(row.label);
      } else {
        yes = false;
      }
      const value = coerce(yes ? "Yes" : "No", Object.assign({}, row, { candidateKey: "" }));
      if (value === null) return { ask: "none of the options say Yes or No" };
      return namedInQuestion || !country ? { value } : { value, reason: `this job is in ${named}; your citizenship is ${country}` };
    }
    if (!named && country && isYesNoRow(row, labels)) {
      return { ask: asksJobCountry ? `you're a citizen of ${country}, and this page doesn't say which country the job is in \u2014 choose your answer` : `you're a citizen of ${country}, and this asks Yes or No \u2014 choose your answer` };
    }
    if (labels.length) {
      const own = countryOption(country, labels);
      if (own) return { value: own, drill: row.kind === "combobox" ? "Citizen" : "" };
      const theirs = country ? labels.filter((l) => countryOf(l, true) === country) : [];
      const pick = theirs.length ? citizenshipOption("Citizen", theirs) : null;
      if (pick) return { value: pick };
      if (countryShare(labels) >= 0.5) {
        return country ? { ask: `${country} isn't one of this list's options \u2014 choose your answer` } : null;
      }
      if (entry && entry.key === "nationality") return null;
      const status = usStatus(bank, country);
      if (!status) return null;
      const value = citizenshipOption(status, labels);
      return value ? { value, readFirst: { key: "citizenship_status", stored: status, country } } : { ask: `none of the options match your citizenship (${country || status})` };
    }
    if (named && entry && entry.key === "citizenship_status") {
      const status = usStatus(bank, country);
      return status ? { value: status, readFirst: { key: "citizenship_status", stored: status, country } } : null;
    }
    if (!country) return null;
    return { value: country, candidates: countryShapes(country), drill: row.kind === "combobox" ? "Citizen" : "" };
  }
  var PRIOR_EMPLOYER_RE = new RegExp(
    "^\\s*(?:(?:have|had)\\s+you\\s+(?:ever\\s+)?(?:been\\s+)?(?:previously\\s+)?(?:employed|worked|work)|(?:are|were)\\s+you\\s+(?:ever\\s+)?(?:a\\s+)?(?:current\\s*(?:or|\\/)\\s*)?(?:former|previous|past)(?:\\s*(?:or|\\/)\\s*current)?\\s+(?:employee|worker|intern|contractor))(?:\\s*\\([^)]*\\))?\\s+(?:directly\\s+)?(?:by|for|at|of)\\s+(.+?)(?=\\s+(?:previously|before|in the past|ever|or\\b|and\\b|as\\b|in any|whether)|\\s*[?(,:*]|$)",
    "i"
  );
  var COMPANY_SUFFIX_RE = /\b(inc|incorporated|ltd|limited|llc|llp|plc|pvt|private|corp|corporation|co|company|gmbh|ag|sa|group|holdings|technologies|technology|solutions|services|analytics|india|global)\b/g;
  var OUR_COMPANY_RE = /^(us|our (company|firm|organi[sz]ation)|this (company|firm|organi[sz]ation)|the company)$/i;
  function companyKey(name) {
    return String(name || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9 ]+/g, " ").replace(COMPANY_SUFFIX_RE, " ").replace(/\s+/g, " ").trim();
  }
  function sameCompany(a, b) {
    const x = companyKey(a), y = companyKey(b);
    if (!x || !y) return false;
    if (x === y) return true;
    const [short, long] = x.length <= y.length ? [x, y] : [y, x];
    if (short.length < 3) return false;
    return (" " + long + " ").includes(" " + short + " ") || short.length >= 4 && long.startsWith(short);
  }
  var HAVE_QUALIFICATION_RE = /^\s*(do|did|have|has)\s+you\b.*?\b(have|hold|possess|complete[ds]?|earn(ed)?|obtain(ed)?|receive[ds]?|attain(ed)?|graduated?)\b/i;
  var NOT_JUST_LEVEL_RE = /\b(degree|diploma|qualification)s? in\b|\b(related|relevant|similar|technical) (field|discipline|area)\b|\bfield of\b|\bequivalent\b|\bexperience\b|\bpursu|\benrolled\b|\bcurrently\b/i;
  var QUALIFICATION_WORD_RE = /\b(degree|diploma|ged|hsc|10\s*\+\s*2|12th|high school|secondary school|bachelor'?s?|master'?s?|doctorate|ph\.? ?d)\b/i;
  var LADDER = 5;
  function educationLevelAnswer(row, ctx, bank) {
    const kind = row.kind;
    if (kind !== "radio" && kind !== "choice" && kind !== "select" && kind !== "combobox") return null;
    const label = String(row.label || "");
    if (!HAVE_QUALIFICATION_RE.test(label) || NOT_JUST_LEVEL_RE.test(label)) return null;
    if (!QUALIFICATION_WORD_RE.test(label)) return null;
    const asked = degreeLevel(label);
    if (asked < 0 || asked >= LADDER) return null;
    const degrees = [bank && bank.degree || ""].concat((ctx && ctx.facts && ctx.facts.educationEntries || []).map((e) => e && e.degree || "")).filter(Boolean);
    const ranks = degrees.map(degreeRank).filter((r) => r < LADDER);
    if (!ranks.length) return null;
    const best = Math.min(...ranks);
    const has = best <= asked;
    const value = coerce(has ? "Yes" : "No", Object.assign({}, row, { candidateKey: "" }));
    if (value === null || !/^(yes|no)\b/i.test(value)) return null;
    const highest = degrees[degrees.map(degreeRank).indexOf(best)];
    return { value, reason: `your education shows ${highest}` };
  }
  function previousEmployerAnswer(row, ctx, bank) {
    const kind = row.kind;
    if (kind !== "radio" && kind !== "choice" && kind !== "select" && kind !== "combobox") return null;
    const opts = (row.options || []).map((o) => String(typeof o === "string" ? o : o && o.label || "").trim()).filter((o) => o && !PLACEHOLDER_RE2.test(o));
    const yesNo = opts.some((o) => /^yes\b/i.test(o)) && opts.some((o) => /^no\b/i.test(o));
    if (opts.length && !yesNo && !opts.some((o) => EMPLOYER_NEVER_RE.test(o))) return null;
    const m = PRIOR_EMPLOYER_RE.exec(String(row.label || "").replace(/\*+\s*$/, ""));
    if (!m) return null;
    let company = m[1].trim().replace(/^(the|a|an)\s+/i, "");
    if (OUR_COMPANY_RE.test(company)) company = String(ctx && ctx.jobCompany || "").trim();
    if (!company || /^(your|my|any)\b/i.test(company) || /\b(government|military|agency|state.owned|public sector)\b/i.test(company)) return null;
    const jobs = (ctx && ctx.facts && ctx.facts.workExperience || []).map((j) => j && j.company).filter(Boolean);
    const named = [bank.current_company, bank.previous_company].filter(Boolean);
    const employers = jobs.concat(named);
    const question = ` ${companyKey(String(row.label || "").split("?")[0])} `;
    const was = employers.find((e) => sameCompany(e, company) || companyKey(e).length >= 3 && question.includes(` ${companyKey(e)} `));
    const value = coerce(was ? "Yes" : "No", Object.assign({}, row, { candidateKey: "previous_employer" }));
    if (value === null) {
      return opts.length && !yesNo ? { ask: `none of the options plainly says ${was ? `you worked at ${company}` : `you never worked at ${company}`}` } : null;
    }
    return {
      value,
      readFirst: { key: "previous_employer", stored: was ? "Yes" : "No" },
      reason: was ? `you worked at ${was}` : `${company} isn't in your work history`
    };
  }
  var EMPLOYER_NEVER_RE = /\b(not|never)\b[^.]*\b(work\w*|employ\w*)\b|\bhaven'?t\b[^.]*\bwork\w*/i;
  var EMPLOYER_BEFORE_RE = /\b(previous|former|past|currently|current)\b[^.]*\b(employee|employed|staff)\b|\bi (have|used to) work(ed)? (at|for)\b/i;
  function previousEmployerOption(answer, options) {
    const labels = (options || []).map((o) => String(typeof o === "string" ? o : o && o.label || "").trim()).filter(Boolean);
    const no = /^no$/i.test(String(answer || "").trim());
    const plain = labels.filter((o) => (no ? /^no\b/i : /^yes\b/i).test(o));
    if (plain.length === 1) return plain[0];
    const said = labels.filter((o) => no ? EMPLOYER_NEVER_RE.test(o) : EMPLOYER_BEFORE_RE.test(o) && !EMPLOYER_NEVER_RE.test(o));
    return said.length === 1 ? said[0] : null;
  }
  var OUTSIDE_WORK_RE = new RegExp([
    /\boutside\s+(employment|jobs?|business(es)?|work|activit(y|ies)|engagements?|interests?)\b/.source,
    /\bsecond(ary)?\s+(employment|jobs?|business(es)?)\b/.source,
    /\b(other|additional)\s+(employment|jobs?)\b(?!\s+(offers?|experience|history))/.source,
    /\bmoonlight\w*|\bside\s+(business|jobs?|gigs?|hustle)\b/.source,
    /\b(other|additional)\s+work\s+outside\b/.source,
    /\bown(ing)?\s+(your\s+own|a)\s+business\b/.source
  ].join("|"), "i");
  var CONFLICT_OF_INTEREST_RE = /\bconflicts?\s+of\s+interests?\b/i;
  var ASKS_IF_RE = /\b(are|do|does|did|will|would|could|can|have|has|is)\s+(you|your|any|there)\b/i;
  var NOT_DECLARING_RE = /\b(agree\w*|acknowledge\w*|understand\w*|read|review\w*|abide|comply|confirm\w*|certify|attest|willing|able to|give up|resolve)\b|\baware of (?!any\b)|\bno\s+(conflicts?|outside)\b|\b(not|n't)\s+(have|engaged?)\b/i;
  var LIST_MARK_RE = /\(\s*(\d{1,2}|[a-z]|i{1,3})\s*\)/gi;
  function outsideEmploymentAnswer(row) {
    const kind = row.kind;
    if (kind !== "radio" && kind !== "choice" && kind !== "select" && kind !== "combobox") return null;
    const opts = (row.options || []).map((o) => String(typeof o === "string" ? o : o && o.label || "").trim()).filter((o) => o && !PLACEHOLDER_RE2.test(o));
    if (opts.length && !(opts.some((o) => /^yes\b/i.test(o)) && opts.some((o) => /^no\b/i.test(o)))) return null;
    const head = String(row.label || "").replace(LIST_MARK_RE, " ").split(/[[(]/)[0];
    const at = head.search(ASKS_IF_RE);
    if (at < 0) return null;
    const question = head.slice(at);
    if (NOT_DECLARING_RE.test(question)) return null;
    const asked = OUTSIDE_WORK_RE.test(question) || CONFLICT_OF_INTEREST_RE.test(question) || CONFLICT_OF_INTEREST_RE.test(head) && !classifySensitive(question);
    if (!asked) return null;
    return coerce("No", Object.assign({}, row, { candidateKey: "" }));
  }
  var STANDING_NO = [
    {
      re: /\bboard of directors\b|\bboard members?\b|\bdirectorships?\b/i,
      reason: "not on any board \u2014 always No"
    },
    {
      re: /\b(drug|alcohol|substance)\w*\b[^?]*\b(abuse|misuse|treat\w*|rehab\w*|dependen\w*|addict\w*)\b/i,
      reason: "no drug / alcohol treatment \u2014 always No"
    },
    {
      re: /\bbankrupt\w*|\binsolven\w*/i,
      reason: "no bankruptcy \u2014 always No"
    },
    {
      re: /\b(dismissed|terminated|fired|discharged)\b[^?]*\b(employer|employment|job|services?|position|company)\b|\basked to resign\b/i,
      reason: "never dismissed \u2014 always No"
    }
  ];
  var STANDING_ASKS_RE = /^\s*(are|do|have|has|were|was|is|did)\s+(you|any)\b/i;
  function standingNoAnswer(row) {
    const kind = row.kind;
    if (kind !== "radio" && kind !== "choice" && kind !== "select" && kind !== "combobox") return null;
    const opts = (row.options || []).map((o) => String(typeof o === "string" ? o : o && o.label || "").trim()).filter((o) => o && !PLACEHOLDER_RE2.test(o));
    if (opts.length && !(opts.some((o) => /^yes\b/i.test(o)) && opts.some((o) => /^no\b/i.test(o)))) return null;
    const head = String(row.label || "").split("?")[0];
    if (!STANDING_ASKS_RE.test(head)) return null;
    const hit = STANDING_NO.find((s) => s.re.test(head));
    if (!hit) return null;
    const value = coerce("No", Object.assign({}, row, { candidateKey: "" }));
    return value === null ? null : { value, reason: hit.reason };
  }
  var DATA_CONSENT_RE = /\bconsent\b/i;
  var DATA_USE_RE = /\b(collect\w*|process\w*)\b/i;
  var DATA_WORD_RE = /\b(information|data)\b/i;
  var DATA_SUBJECT_RE = /\b(disabilit\w*|gender|sex|race|racial|ethnic\w*|sexual orientation|health|veteran|military|religio\w*|demographic)\b/i;
  function dataConsentAnswer(row) {
    const kind = row.kind;
    if (kind !== "radio" && kind !== "choice" && kind !== "select" && kind !== "combobox" && kind !== "checkbox") return null;
    const head = String(row.label || "").split(/[.?]\s/)[0];
    if (!DATA_CONSENT_RE.test(head) || !DATA_USE_RE.test(head) || !DATA_WORD_RE.test(head) || !DATA_SUBJECT_RE.test(head)) return null;
    const value = coerce("Yes", Object.assign({}, row, { candidateKey: "" }));
    return value === null ? { ask: "no option here says Yes \u2014 choose your answer" } : { value };
  }
  var SCREENING_RE = /\bscreening\b|\bbackground (checks?|screens?|verifications?|investigations?)\b|\breference checks?\b/i;
  var AGREES_RE = /\b(happy|willing|agree\w*|consent\w*|authori[sz]\w*|accept\w*|ok(ay)? with|comfortable|continue|proceed|submit to|undergo)\b/i;
  var ABOUT_PAST_RE = /\b(ever|failed|refused|previously)\b/i;
  function backgroundScreeningAnswer(row) {
    const kind = row.kind;
    if (kind !== "radio" && kind !== "choice" && kind !== "select" && kind !== "combobox") return null;
    const opts = (row.options || []).map((o) => String(typeof o === "string" ? o : o && o.label || "").trim()).filter((o) => o && !PLACEHOLDER_RE2.test(o));
    if (opts.length && !(opts.some((o) => /^yes\b/i.test(o)) && opts.some((o) => /^no\b/i.test(o)))) return null;
    const label = String(row.label || "");
    const end = label.lastIndexOf("?");
    if (end < 0) return null;
    const question = label.slice(0, end);
    if (!SCREENING_RE.test(question) || !AGREES_RE.test(question) || ABOUT_PAST_RE.test(question)) return null;
    return coerce("Yes", Object.assign({}, row, { candidateKey: "" }));
  }
  function blockBank(block) {
    const e = block.entry || {};
    if (block.kind === "education") {
      return {
        degree: e.degree || "",
        major: e.field || "",
        university: e.school || "",
        gpa: e.gpa || "",
        graduation_date: e.to || ""
      };
    }
    return { current_company: e.company || "", current_job_title: e.title || "", location: e.location || "" };
  }
  var BLOCK_START_RE = /^(start|from|joining) date$/i;
  var BLOCK_END_RE = /^(end|to|leaving|relieving) date$/i;
  var BLOCK_PASSING_RE = /^((qualification|passing|graduation|completion) year|year of (passing|graduation|completion))$/i;
  function entryIso(v, yearOnly) {
    const s = String(v || "").trim();
    const y = (s.match(/\b(19|20)\d{2}\b/) || [])[0];
    if (!y) return "";
    const m = yearOnly ? null : s.match(/^(\d{1,2})\/\d{4}$/) || s.match(/^\d{4}-(\d{1,2})/);
    return `${y}-${m ? m[1].padStart(2, "0") : "01"}-01`;
  }
  function blockFieldAnswer(row, block) {
    const label = String(row.label || "").replace(/^\*\s*|\s*\*$/g, "").trim();
    const e = block.entry || {};
    const school = block.kind === "education";
    const date = (v, what) => {
      const iso = entryIso(v, school);
      const value = iso ? formatDateForField(iso, row.hints || {}) : "";
      if (!value) return { reason: `no ${what} for this entry in your profile` };
      return { value, reason: school ? `${what} from your profile \u2014 only the year is known, check the day and month` : `${what} from your profile` };
    };
    if (BLOCK_START_RE.test(label)) return date(e.from, "start date");
    if (BLOCK_END_RE.test(label)) {
      return e.current ? { reason: "you still work here" } : date(e.to, "end date");
    }
    if (school && BLOCK_PASSING_RE.test(label)) return date(e.to, "year of passing");
    if (school && /^(college|institute|institution|school)(\/(college|institute|institution|school))?( name)?$/i.test(label)) {
      return e.school ? { value: e.school, reason: "from your profile" } : { reason: "no school name for this entry in your profile" };
    }
    if (!school && /^(designation|(job )?title|position)$/i.test(label)) {
      return e.title ? { value: e.title, reason: "from your profile" } : { reason: "no job title for this entry in your profile" };
    }
    return null;
  }
  function degreeRank(text) {
    const entry = degreeEntry(text);
    const i = degreeLevel(entry && entry.level ? entry.level : text);
    return i < 0 ? DEGREE_LEVELS.length : i;
  }
  function sfEducationAnswer(row, education) {
    if (!education) return "";
    const label = String(row.label || "").replace(/\*+\s*$/, "").trim();
    if (/^highest level of education\b/i.test(label)) return education.degree || "";
    if (/^major\b.*\bhighest education\b/i.test(label)) return education.major || "";
    if (/^country\/region where you obtained the highest education$/i.test(label)) return education.country || "";
    if (/^institution\/university$/i.test(label)) return education.institution || "";
    return "";
  }
  var SIGNATURE_RE = /^\s*(typed |electronic |e-?|digital )?signature\b|\bsign (with )?your (full |legal )?name\b|\btype your (full |legal )?name to (sign|agree|acknowledge)\b/i;
  function birthYearAnswer(row, category, bank) {
    const sig = questionSignature(row.label);
    const dob = String(bank && bank.date_of_birth || "").trim();
    const year = /^\d{4}/.test(dob) ? dob.slice(0, 4) : "";
    if (category === "birth" && /\byear of birth\b|\bbirth year\b/.test(sig)) {
      return year ? { value: year, reason: "the year of your date of birth" } : { ask: "add your date of birth to your profile, or type the year here" };
    }
    if (category === "citizenship" && /\byear\b/.test(sig) && /\b(citizenship|permanent residen\w*)\b/.test(sig) && /\b(began|begin|begun|start\w*)\b/.test(sig)) {
      const citizen = countryOf(String(bank && bank.nationality || ""));
      const born = countryOf(String(bank && (bank.country_of_birth || bank.nationality) || ""));
      if (year && citizen && born === citizen) return { value: year, reason: `citizen of ${citizen} since birth \u2014 your birth year` };
      return { ask: "filled only for a citizen of the country they were born in \u2014 type the year" };
    }
    if (category === "citizenship" && /\byear\b/.test(sig)) return { ask: "type the year here" };
    return null;
  }
  var WILLING_RE = /\b(open to|willing to|able to|comfortable( with)?|prepared to|happy to|okay with|ok with|amenable to|interested in)\b/i;
  var WORK_THERE_RE = /\brelocat\w*|\bin[\s-]?person\b|\bin (the |an |our |one of our )?offices?\b|\bfrom (the|our|an) office\b|\bon[\s-]?site\b|\bonsite\b|\bhybrid\b|\bcommut\w*|\breturn to (the )?office\b/i;
  var WILLING_ASKS_RE = /^\s*(are|would|will|do|can|is)\s+you\b/i;
  function willingToWorkThereAnswer(row) {
    const kind = row.kind;
    if (kind !== "radio" && kind !== "choice" && kind !== "select" && kind !== "combobox") return null;
    const opts = (row.options || []).map((o) => String(typeof o === "string" ? o : o && o.label || "").trim()).filter((o) => o && !PLACEHOLDER_RE2.test(o));
    if (opts.length && !(opts.some((o) => /^yes\b/i.test(o)) && opts.some((o) => /^no\b/i.test(o)))) return null;
    const head = String(row.label || "").split("?")[0];
    if (!WILLING_ASKS_RE.test(head) || !WILLING_RE.test(head) || !WORK_THERE_RE.test(head)) return null;
    if (/\b(not|unable|unwilling)\b/i.test(head)) return null;
    return coerce("Yes", Object.assign({}, row, { candidateKey: "" }));
  }
  var GOV_NEGATED_RE = /\b(not|neither|nor|none)\b/i;
  var GOV_OTHERS_RE = /\bassociates?\b|\bbusiness (partners?|relationships?)\b|\bfriends?\b|\bclose (personal|business)\b|\bpolitically exposed\b/i;
  var GOV_FAMILY_RE = /\bfamily\b|\brelatives?\b|\bspouses?\b|\bpartners?\b|\bparents?\b|\bsiblings?\b|\bbrothers?\b|\bsisters?\b|\bchild(ren)?\b|\bsons?\b|\bdaughters?\b|\bin-?laws?\b|\bhousehold\b|\brelated to\b/i;
  var GOV_SELF_RE = /\b(are|were) you\b|\bhave you (ever )?(been|held|served|occupied)\b|\bdo you (currently )?(hold|occupy|serve)\b|\bi (am|was|have been)\b/i;
  var GOV_OPEN_ENDED_RE = /\bever\b|\bat any time\b|\bnow or in the past\b|\b(past|current) or (present|former)\b|\bformer(ly)?\b|\bha(ve|s) (you |\w+ )?been\b/i;
  var GOV_TIME_LIMIT_RE = /\b(within|during|in) the (last|past|previous|preceding)\b|\b(last|past|previous|preceding) (\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\b/i;
  function governmentOfficialAnswer(row, bank) {
    const label = String(row.label || "");
    if (isConditionalFollowUp(label)) return { followUp: true };
    const kind = row.kind;
    if (kind !== "radio" && kind !== "choice" && kind !== "select" && kind !== "combobox") {
      return { ask: "we fill this question as a Yes / No only \u2014 choose your answer" };
    }
    const head = (label.includes("?") ? label.split("?")[0] : label.split(/\.\s/)[0]).slice(0, 400);
    if (GOV_NEGATED_RE.test(head)) return { ask: 'worded as a "not" statement \u2014 choose your answer' };
    if (GOV_OTHERS_RE.test(head)) return { ask: "asks about people your profile answers don't cover \u2014 choose your answer" };
    const family = GOV_FAMILY_RE.test(head);
    const self = GOV_SELF_RE.test(head.replace(/\b(are|were) you (related|connected) to\b/ig, ""));
    if (!family && !self) return { ask: "we could not tell whose government role this asks about \u2014 choose your answer" };
    const answers = [];
    if (self) answers.push(String(bank && bank.is_government_official || ""));
    if (family) answers.push(String(bank && bank.family_government_official || ""));
    if (answers.some((a) => a !== "Yes" && a !== "No")) {
      return { profile: "add your government-official answers to your profile" };
    }
    let answer = null;
    if (answers.every((a) => a === "No")) answer = "No";
    else if (answers.length === 1 && GOV_OPEN_ENDED_RE.test(head) && !GOV_TIME_LIMIT_RE.test(head)) answer = "Yes";
    if (!answer) return { ask: "your profile says Yes \u2014 check it applies to what this question asks" };
    const value = coerce(answer, Object.assign({}, row, { candidateKey: "" }));
    if (value === null) return { ask: `none of the options match your profile answer (${answer})` };
    const whose = self && family ? "you or your family" : self ? "you" : "your family";
    return { value, reason: `your profile: ${answer === "No" ? "no government official" : "a government official"} (${whose})` };
  }
  var CRIME_HISTORY_RE = /\bconvict\w*|\bcriminal (record|history|charges?|offen[cs]es?|convictions?|proceedings?|cases?)\b|\bfelon(y|ies)\b|\bmisdemean\w*|\bpending (criminal )?charges?\b|\bcharged with\b|\bpleaded? (guilty|no contest)\b/i;
  var CRIME_EXCLUSION_RE = /\b(other than|excluding|except( for)?|not including|apart from)\b[^,;)?]*|\b(that|which) (has|have) not been [^,;)?]*/gi;
  var CRIME_CONSENT_RE = /\bconsent\w*|\bauthori[sz]\w*|\bagree\w*|\bwilling\b|\bsubmit to\b|\bundergo\b|\bpass\b/i;
  var CRIME_STATEMENT_RE = /\b(confirm|certify|declare|attest)\b|\bi (have|had|am) (no|not|never)\b|\b(not|never|neither|nor|none)\b/i;
  var CRIME_UNCOVERED_RE = /\bfamily\b|\brelatives?\b|\bspouse\b/i;
  var CRIME_SELF_RE = /\b(have|are|were|do|did) you\b|\byou (have|are|were)\b|\bi (have|am|was)\b/i;
  function criminalHistoryAnswer(row) {
    const label = String(row.label || "");
    if (isConditionalFollowUp(label)) return { followUp: true };
    const head = (label.includes("?") ? label.split("?")[0] : label.split(/\.\s/)[0]).slice(0, 400);
    const core = head.replace(CRIME_EXCLUSION_RE, " ");
    if (!CRIME_HISTORY_RE.test(core) || CRIME_CONSENT_RE.test(core)) {
      return { ask: "we never guess this \u2014 choose your answer" };
    }
    const kind = row.kind;
    if (kind !== "radio" && kind !== "choice" && kind !== "select" && kind !== "combobox") {
      return { ask: "we fill this question as a Yes / No only \u2014 choose your answer" };
    }
    if (CRIME_STATEMENT_RE.test(core)) return { ask: "worded as a statement \u2014 choose your answer" };
    if (CRIME_UNCOVERED_RE.test(core)) return { ask: "asks about someone else's record \u2014 choose your answer" };
    if (!CRIME_SELF_RE.test(core)) return { ask: "we never guess this \u2014 choose your answer" };
    const value = coerce("No", Object.assign({}, row, { candidateKey: "" }));
    if (value === null) return { ask: "none of the options say No \u2014 choose your answer" };
    return { value, reason: "no criminal record \u2014 always No" };
  }
  var MAX_PROMPT_SKILLS = 25;
  function splitSkills(text) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const part of String(text || "").split(/[,;|\n]+/)) {
      const s = part.trim();
      if (!s || seen.has(s.toLowerCase())) continue;
      seen.add(s.toLowerCase());
      out.push(s);
      if (out.length >= MAX_PROMPT_SKILLS) break;
    }
    return out;
  }
  function savedEntry(label, saved) {
    const sig = questionSignature(label);
    if (!sig) return null;
    const hit = (saved || []).find((s) => s && questionSignature(s.question) === sig);
    const answer = hit ? String(hit.answer || "").trim() : "";
    return answer ? { question: hit.question, answer, variants: hit.variants || [] } : null;
  }
  function savedSource(entry, variant) {
    const v = variant || [...entry.variants || []].reverse().find((x) => x && x.answer === entry.answer);
    return { question: entry.question || "", answer: entry.answer, options: v && v.options || [] };
  }
  var SAVED_LIST_KINDS = /* @__PURE__ */ new Set(["select", "combobox", "radio", "choice", "checkbox"]);
  function savedValue(entry, row) {
    if (!entry) return null;
    const labels = (row.options || []).map((o) => typeof o === "string" ? o : o && o.label || "").filter(Boolean);
    if (SAVED_LIST_KINDS.has(row.kind)) {
      if (!labels.length && (row.kind === "select" || row.kind === "combobox")) {
        return {
          value: entry.answer,
          savedFrom: savedSource(entry),
          readFirst: { key: "saved", stored: entry.answer, entry }
        };
      }
      if (entry.variants && entry.variants.length) {
        const pick = pickSaved(entry, labels);
        return pick ? { value: pick, savedFrom: savedSource(entry, pickSavedVariant(entry, labels)) } : { aside: savedSource(entry) };
      }
    }
    const value = coerce(entry.answer, row);
    return value === null ? { aside: savedSource(entry) } : { value, savedFrom: savedSource(entry) };
  }
  function savedFromServer(d, row, answer) {
    if (!answer || answer.source !== "saved_answer") return;
    const labels = (row.options || []).map((o) => typeof o === "string" ? o : o && o.label || "").filter(Boolean);
    const entry = {
      question: answer.matchedQuestion || row.label,
      answer: String(answer.value || ""),
      variants: answer.variants || []
    };
    d.savedFrom = labels.length ? { question: entry.question, answer: entry.answer, options: labels } : savedSource(entry);
    if (!entry.variants.length || row.kind !== "select" && row.kind !== "combobox" || labels.length) return;
    d.readFirst = { key: "saved", stored: entry.answer, entry };
  }
  var YES_RE = /^(yes|y|true)$/i;
  var NO_RE = /^(no|n|false)$/i;
  function workAuthStatement(authorized, sponsorship, options, citizenHere) {
    const auth = String(authorized || "").trim();
    const spons = String(sponsorship || "").trim();
    let test;
    if (YES_RE.test(spons)) {
      test = (o) => /\b(require|need)s?\b.*\bsponsor/i.test(o) && !/\b(not|don'?t|never)\b/i.test(o);
    } else if (YES_RE.test(auth) && NO_RE.test(spons)) {
      test = (o) => /\bauthori[sz]ed\b/i.test(o) && /\bany employer\b/i.test(o) && !/\bnot\b/i.test(o) || /^\s*yes\b.*\bwithout\s+(any\s+)?(restrictions?|limitations?|sponsorship)\b/i.test(o);
    } else if (NO_RE.test(auth) && NO_RE.test(spons)) {
      test = (o) => /\bnot (legally )?authori[sz]ed\b|\bunauthori[sz]ed\b/i.test(o) && !/\bsponsor/i.test(o);
    } else {
      return null;
    }
    const hits = (options || []).filter(test);
    if (hits.length === 1) return hits[0];
    if (hits.length || !YES_RE.test(auth) || !NO_RE.test(spons)) return null;
    const yes = (options || []).filter((o) => /^\s*yes\b/i.test(o));
    const stated = yes.filter((o) => citizenHere === false ? /\b(permit|visa)\b/i.test(o) && !/\bcitizen/i.test(o) : /\bcitizen/i.test(o));
    if (stated.length === 1) return stated[0];
    return yes.length === 1 ? yes[0] : null;
  }
  function ethnicityShapes(text) {
    const i = ethnicityGroup(text);
    return i < 0 ? [] : ETHNICITY_GROUPS[i].shapes;
  }
  function ethnicityGuardFor(stored) {
    return function ethnicityGuard(candidate, option) {
      const want = ethnicityGroup(candidate);
      if (want < 0) return true;
      if (ethnicityGroup(option) !== want) return false;
      const plain = String(option).replace(/\s*\(\s*not hispanic or latino\s*\)\s*/i, " ").trim();
      return sameText(candidate, option) || sameText(candidate, plain) || widensOrEquals(stored, option) || widensOrEquals(stored, plain);
    };
  }
  function sameText(a, b) {
    return normalizeOptionText(a) === normalizeOptionText(b);
  }
  function widensOrEquals(stored, option) {
    const a = normalizeOptionText(stored);
    const b = normalizeOptionText(option);
    if (!a || !b) return false;
    if (a === b) return true;
    const want = new Set(a.split(" ").filter(Boolean));
    const got = new Set(b.split(" ").filter(Boolean));
    return [...got].every((t) => want.has(t));
  }
  function degreeLevel(text) {
    return DEGREE_LEVELS.findIndex((l) => l.test.test(String(text || "")));
  }
  function degreeShapes(text) {
    const i = degreeLevel(text);
    return i < 0 ? [] : DEGREE_LEVELS[i].shapes;
  }
  function degreeLevelAgrees(candidate, option) {
    const want = degreeLevel(candidate);
    if (want < 0) return true;
    return degreeLevel(option) === want;
  }
  function degreeReadsTheSame(candidate, option) {
    const a = normalizeOptionText(candidate);
    const b = normalizeOptionText(option);
    if (!a || !b) return false;
    if (a === b) return true;
    const want = new Set(a.split(" ").filter(Boolean));
    const got = new Set(b.split(" ").filter(Boolean));
    const subset = (small, large) => [...small].every((t) => large.has(t));
    if (subset(got, want)) return true;
    if (subset(want, got)) return want.size / got.size >= 0.5;
    return false;
  }
  function degreeGuard(candidate, option) {
    return degreeLevelAgrees(candidate, option) && degreeReadsTheSame(candidate, option);
  }
  var DEGREE_CATALOG = [
    {
      test: /\bph\.? ?d\b|doctor of philosophy|\bdoctorate\b|\bdoctoral\b/i,
      spellings: ["PhD", "Doctor of Philosophy (Ph.D.)", "Doctor of Philosophy"],
      level: "phd"
    },
    {
      test: /\bm\.d\.?(?![a-z])|^md$|doctor of medicine/i,
      spellings: ["MD", "Doctor of Medicine (M.D.)", "Doctor of Medicine"],
      level: null
    },
    {
      test: /\bj\.d\.?(?![a-z])|^jd$|juris doctor/i,
      spellings: ["JD", "Juris Doctor (J.D.)", "Juris Doctor"],
      level: null
    },
    {
      test: /\bm\.? ?tech\b|master of technology/i,
      spellings: ["MTech", "Master of Technology"],
      level: "master"
    },
    {
      test: /\bm\.e\.?(?![a-z])|^me$|master of engineering/i,
      spellings: ["M.E.", "Master of Engineering"],
      level: "master"
    },
    {
      test: /\bmca\b|master of computer application/i,
      spellings: ["MCA", "Master of Computer Applications"],
      level: "master"
    },
    {
      test: /\bm\.? ?b\.? ?a\b|master of business administration/i,
      spellings: ["MBA", "Master of Business Administration (M.B.A.)", "Master of Business Administration"],
      level: "master"
    },
    {
      test: /\bm\.? ?sc\b|\bm\.s\.?(?![a-z])|^ms$|master of science/i,
      spellings: ["M.Sc", "M.S.", "Master of Science", "Master of Science (M.S.)"],
      level: "master"
    },
    {
      test: /\bm\.a\.?(?![a-z])|^ma$|master of arts/i,
      spellings: ["M.A.", "Master of Arts"],
      level: "master"
    },
    {
      test: /\bm\.? ?com\b|master of commerce/i,
      spellings: ["M.Com", "Master of Commerce"],
      level: "master"
    },
    {
      test: /\bb\.? ?tech\b|bachelor of technology/i,
      spellings: ["BTech", "Bachelor of Technology"],
      level: "bachelor"
    },
    {
      test: /\bb\.e\.?(?![a-z])|^be$|bachelor of engineering/i,
      spellings: ["B.E.", "Bachelor of Engineering"],
      level: "bachelor"
    },
    {
      test: /\bbca\b|bachelor of computer application/i,
      spellings: ["BCA", "Bachelor of Computer Applications"],
      level: "bachelor"
    },
    {
      test: /\bbba\b|bachelor of business administration/i,
      spellings: ["BBA", "Bachelor of Business Administration"],
      level: "bachelor"
    },
    {
      test: /\bb\.? ?sc\b|\bb\.s\.?(?![a-z])|^bs$|bachelor of science/i,
      spellings: ["B.Sc", "B.S.", "Bachelor of Science", "Bachelor of Science (B.S.)"],
      level: "bachelor"
    },
    {
      test: /\bb\.a\.?(?![a-z])|^ba$|bachelor of arts/i,
      spellings: ["B.A.", "Bachelor of Arts"],
      level: "bachelor"
    },
    {
      test: /\bb\.? ?com\b|bachelor of commerce/i,
      spellings: ["B.Com", "Bachelor of Commerce"],
      level: "bachelor"
    },
    {
      test: /\bassociate'?s?\b/i,
      spellings: ["Associate's Degree", "Associates", "Associate"],
      level: "associate"
    },
    // Status answers (Workday NVIDIA's list) — exact only. "Some post college"
    // before "Some college", and post-diploma before diploma.
    { test: /some post ?college/i, spellings: ["Some post college"], level: null },
    { test: /some college/i, spellings: ["Some college"], level: null },
    { test: /technical|other training/i, spellings: ["Technical/other training"], level: null },
    { test: /post[- ]?diploma/i, spellings: ["Post-diploma studies"], level: null },
    { test: /\bno degree\b|^none$/i, spellings: ["No Degree", "None"], level: null },
    // India's Class XII under its other names: Deloitte lists it "Class XII" (Oct 2026).
    // Its own entry: "Secondary School" is Class X there, and never "Class XII".
    {
      test: /\b(higher secondary|senior secondary|12th|hsc|class (xii|12))\b/i,
      spellings: ["Higher Secondary", "Senior Secondary", "Class XII", "Class 12", "12th", "XII", "HSC"],
      level: "high school"
    },
    {
      test: /\b(high school|secondary school|higher secondary|12th|hsc)\b/i,
      spellings: ["High School", "High School or equivalent", "High School Diploma", "Secondary School"],
      level: "high school"
    },
    // A university diploma is not a polytechnic one: each is offered only as itself.
    { test: /university diploma/i, spellings: ["University Diploma"], level: null },
    // Not widened: the only "diploma level" phrasing is "Diploma" itself, and
    // widening would read "University Diploma" as containing it.
    { test: /\bdiploma\b/i, spellings: ["Diploma"], level: null }
  ];
  function degreeEntry(text) {
    const t = String(text || "").trim();
    return t ? DEGREE_CATALOG.find((e) => e.test.test(t)) || null : null;
  }
  var compactDegree = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  function degreeOption(stored, options) {
    const labels = (options || []).map((o) => typeof o === "string" ? o : o.label).filter(Boolean);
    if (!labels.length) return null;
    const entry = degreeEntry(stored);
    if (!entry) {
      return bestCandidateMatch(uniq(degreeShapes(stored).concat([stored])), labels, degreeGuard) || iscedOption(stored, null, labels);
    }
    const byCompact = new Map(labels.map((l) => [compactDegree(l), l]));
    for (const s of [stored].concat(entry.spellings)) {
      const hit = byCompact.get(compactDegree(s));
      if (hit) return hit;
    }
    const spelled = new Set([stored].concat(entry.spellings).map(compactDegree));
    const paired = labels.find((l) => {
      const parts = l.split(/\s*\/\s*|\s+or\s+/i).filter(Boolean);
      return parts.length > 1 && parts.some((part) => spelled.has(compactDegree(part)));
    });
    if (paired) return paired;
    if (!entry.level) return null;
    return bestCandidateMatch(degreeShapes(entry.level), labels, degreeGuard) || iscedOption(stored, entry, labels);
  }
  var SCHOOL_LEAVING_RE = /\bhigh school\b|(?<!post[- ])\bsecondary\b|\bsenior school\b|\b1[02]th\b|\bclass\s*(x|xii|10|12)\b|\bxii\b|\bhsc\b|\bssc\b|\b10\s*\+\s*2\b|\bged\b|\bintermediate\b|\bmatric\w*|\bpre-?university\b|\bpuc\b|\ba[- ]levels?\b/i;
  function highSchoolDiploma(stored, options) {
    const entry = degreeEntry(stored);
    if (!entry || entry.level !== "high school") return null;
    const labels = (options || []).map((o) => typeof o === "string" ? o : o.label).filter(Boolean);
    if (labels.some((l) => SCHOOL_LEAVING_RE.test(l))) return null;
    return labels.find((l) => /^diploma$/i.test(l.trim())) || null;
  }
  var ISCED_BY_LEVEL = [8, 7, 6, 5, 3, null];
  var ISCED_RE = /\bISCED\s*(\d)(?:\s*[–-]\s*(\d))?/i;
  function iscedLevelOf(stored, entry) {
    const i = degreeLevel(entry && entry.level ? entry.level : stored);
    return i < 0 ? null : ISCED_BY_LEVEL[i];
  }
  function iscedCovers(option, n) {
    const m = ISCED_RE.exec(option);
    if (!m) return false;
    const lo = Number(m[1]), hi = m[2] ? Number(m[2]) : lo;
    return n >= lo && n <= hi;
  }
  function iscedOption(stored, entry, labels) {
    const n = iscedLevelOf(stored, entry);
    if (n == null) return null;
    const same = labels.filter((l) => iscedCovers(l, n));
    if (same.length <= 1) return same[0] || null;
    const lead = (l) => l.split("(")[0];
    if (entry) {
      const own = same.filter((l) => entry.test.test(lead(l)));
      if (own.length === 1) return own[0];
    }
    const generic = same.filter((l) => {
      const e = degreeEntry(lead(l));
      return !e || e === entry;
    });
    return generic.length === 1 ? generic[0] : null;
  }
  function uniq(list) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const v of list) {
      const t = String(v == null ? "" : v).trim();
      if (!t || seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase());
      out.push(t);
    }
    return out;
  }
  function bankValue(key, bank) {
    const b = bank || {};
    if (key === "phone_country_code") return splitPhone(String(b.phone || "")).dialCode || "";
    if (key === "how_did_you_hear_about_us") return HEARD_VIA;
    return b[key];
  }
  function candidatesFor(key, value, bank) {
    const b = bank || {};
    const text = String(value == null ? "" : value).trim();
    if (key === "phone_country_code") {
      const country2 = String(b.address_country || "").trim();
      return uniq([
        country2 ? `${text} (${country2})` : "",
        country2 ? `${country2} (${text})` : "",
        text,
        country2
      ]);
    }
    if (key === "degree") {
      const entry = degreeEntry(text);
      if (!entry) return uniq(degreeShapes(text).concat([text]));
      return uniq([text].concat(entry.spellings, entry.level ? degreeShapes(entry.level) : []));
    }
    if (key === "race_ethnicity") return uniq([text].concat(ethnicityShapes(text)));
    if (key === "how_did_you_hear_about_us") return [HEARD_VIA, HEARD_VIA_FALLBACK];
    if (EEO_GROUPS[key]) return uniq([text].concat(eeoShapes(key, text)));
    if (!LOCATION_KEYS.has(key)) return text ? [text] : [];
    const city = String(b.address_city || "").trim();
    const state2 = String(b.address_state || "").trim();
    const country = String(b.address_country || "").trim();
    const full = String(b.location || "").trim();
    if (key === "address_country") {
      const plus = splitPhone(String(b.phone || "")).dialCode;
      return uniq([text, plus, plus && country ? `${country} (${plus})` : ""]);
    }
    const cityStateCountry = city && state2 && country ? `${city}, ${state2}, ${country}` : "";
    const cityState = city && state2 ? `${city}, ${state2}` : "";
    if (key === "address_city") {
      return uniq([cityStateCountry, cityState, city && country ? `${city}, ${country}` : "", city, text]);
    }
    if (key === "address_state") {
      return uniq([cityStateCountry, state2 && country ? `${state2}, ${country}` : "", state2, text]);
    }
    return uniq([
      full,
      cityStateCountry,
      cityState,
      city,
      state2 && country ? `${state2}, ${country}` : "",
      state2,
      country,
      text
    ]);
  }
  var OTHER_OPTION_MARKERS = [
    "other",
    "none of the above",
    "not listed",
    "not applicable",
    "n/a",
    "outside",
    "elsewhere",
    "rest of world"
  ];
  function findOtherOption(options) {
    for (const opt of options || []) {
      const label = String(typeof opt === "string" ? opt : opt && opt.label || "").toLowerCase().trim();
      if (!label) continue;
      if (OTHER_OPTION_MARKERS.some((m) => label === m || label.startsWith(m + " ") || label.startsWith(m + ","))) {
        return typeof opt === "string" ? opt : opt.label;
      }
    }
    return null;
  }
  function bestCandidateMatch(candidates, options, guard) {
    if (!options || !options.length) return null;
    const labels = options.map((o) => typeof o === "string" ? o : o.label);
    for (const candidate of candidates || []) {
      const allowed = guard ? labels.filter((l) => guard(candidate, l)) : labels;
      if (!allowed.length) continue;
      const hit = bestOptionMatch(candidate, allowed);
      if (hit == null) continue;
      const label = typeof hit === "string" ? hit : hit.label;
      if (sharesWord(candidate, label)) return label;
    }
    return null;
  }
  function sharesWord(a, b) {
    const wordsOf = (t) => new Set(String(t || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean));
    const left = wordsOf(a);
    for (const w of wordsOf(b)) if (left.has(w)) return true;
    return false;
  }
  function coerce(value, row) {
    const text = String(value == null ? "" : value).trim();
    if (!text) return null;
    if (row.kind === "checkbox" || row.kind === "radio" || row.kind === "choice") {
      return coerceChoice(text, row);
    }
    if (row.kind === "date-parts") {
      return formatDateForField(text, { type: "date" }) || null;
    }
    if (row.kind === "select" || row.kind === "combobox") {
      const options = (row.options || []).map((o) => typeof o === "string" ? o : o.label);
      if (!options.length) {
        return LOCATION_KEYS.has(row.candidateKey) && row.candidates && row.candidates.length ? row.candidates[0] : text;
      }
      return pickFromOptions(text, row, options);
    }
    const hints = row.hints || {};
    if (hints.type !== "date" && hints.type !== "month" && yearOnlyField(row)) {
      return (text.match(/\b(19|20)\d{2}\b/) || [])[0] || null;
    }
    if (hints.type === "date" || hints.type === "month" || looksLikeDateField(row)) {
      const shaped = formatDateForField(IMMEDIATELY_RE.test(text) ? todayIso() : text, hints);
      return shaped || null;
    }
    if (hints.type === "tel" || /phone|mobile|contact number/i.test(row.label || "") || namesPhone(row.label)) {
      return shapePhone(text, row);
    }
    if (hints.type === "number") {
      const ph = /^\s*\+/.test(text) ? splitPhone(text.trim()) : null;
      if (ph && ph.dialCode && ph.national.length >= 6) return ph.national;
      const numeric = text.replace(/[^\d.]/g, "");
      return numeric || null;
    }
    if (hints.maxLength && text.length > hints.maxLength) {
      return text.length > PROSE_LENGTH ? null : text.slice(0, hints.maxLength);
    }
    return text;
  }
  function declineFallback(text, options) {
    if (!looksLikeDecline(text)) return null;
    const found = findDeclineOption(options);
    return found == null ? null : typeof found === "string" ? found : found.label;
  }
  function yearOnlyField(row) {
    const hints = row.hints || {};
    const label = String(row.label || "");
    const placeholder = String(hints.placeholder || "");
    if (/\b(dd?|mm?|month|day)\b/i.test(`${placeholder} ${hints.format || ""} ${hints.pattern || ""}`)) return false;
    if (/^\s*yyyy\s*$/i.test(placeholder)) return true;
    if (hints.type === "number" && /\byear\b/i.test(`${label} ${placeholder}`)) return true;
    return /\byear\b/i.test(label) && !/\b(month|day|dd|mm)\b/i.test(label);
  }
  function looksLikeDateField(row) {
    const hints = row.hints || {};
    const hint = `${hints.placeholder || ""} ${hints.format || ""} ${row.label || ""}`;
    return /\b(date|dd\s*\/\s*mm|mm\s*\/\s*dd|yyyy)\b/i.test(hint);
  }
  var IMMEDIATELY_RE = /^\s*(immediate(ly)?|asap|as soon as possible|right away|now)\s*\.?\s*$/i;
  function todayIso() {
    const d = /* @__PURE__ */ new Date();
    const pad2 = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }
  function pickFromOptions(text, row, options) {
    if (row.candidateKey === "citizenship_status") {
      return row.country && countryOption(row.country, options) || citizenshipOption(text, options);
    }
    if (row.candidateKey === "degree") {
      return degreeOption(text, options) || (row.kind === "select" || row.wholeList ? highSchoolDiploma(text, options) : null);
    }
    if (row.candidateKey === "previous_employer") return previousEmployerOption(text, options);
    if (row.candidateKey === "years_of_experience") {
      const band = experienceBand(text, options);
      if (band !== void 0) return band;
      const yn = yearsYesNo(text, row.label, options);
      if (yn !== void 0) return yn;
    }
    const country = countryOf(text);
    if (country && countryShare(options) >= 0.5) {
      return countryOption(country, options) || (row.hints && row.hints.paged ? country : null);
    }
    if (row.candidateKey === "authorized_to_work_in_country" && !options.some((o) => YES_RE.test(o.trim()) || NO_RE.test(o.trim()))) {
      return workAuthStatement(text, row.sponsorship, options, row.citizenHere);
    }
    const candidates = row.candidates && row.candidates.length ? row.candidates : [text];
    const guard = row.candidateKey === "degree" ? degreeGuard : row.candidateKey === "race_ethnicity" ? ethnicityGuardFor(candidates[0]) : EEO_GROUPS[row.candidateKey] ? eeoGuardFor(row.candidateKey, candidates[0]) : null;
    const bare = READ_FIRST_KEYS.has(row.candidateKey) ? options.map(stripRegionSuffix) : options;
    const match = bestCandidateMatch(candidates, bare, guard);
    if (match != null) return options[bare.indexOf(match)];
    return declineFallback(text, options);
  }
  function experienceBand(text, options) {
    const m = String(text || "").match(/\d+(?:\.\d+)?/);
    if (!m) return void 0;
    const years = parseFloat(m[0]);
    const bands = options.map((o) => ({ option: o, band: yearBand(o) })).filter((x) => x.band);
    if (bands.length < 2) return void 0;
    const holds = (b, y) => (b.loOpen ? y > b.lo : y >= b.lo) && (b.hiOpen ? y < b.hi : y <= b.hi);
    for (const y of years === Math.floor(years) ? [years] : [years, Math.floor(years)]) {
      const fits = bands.filter((x) => holds(x.band, y));
      if (!fits.length) continue;
      const starts = fits.find((x) => x.band.lo === y && !x.band.loOpen);
      return (starts || fits[0]).option;
    }
    return null;
  }
  function yearsYesNo(text, label, options) {
    const yes = options.filter((o) => /^\s*yes\b/i.test(String(o)));
    const no = options.filter((o) => /^\s*no\b/i.test(String(o)));
    if (yes.length !== 1 || no.length !== 1) return void 0;
    const m = String(text || "").match(/\d+(?:\.\d+)?/);
    if (!m) return void 0;
    const years = parseFloat(m[0]);
    const need = yearsAsked(label);
    if (!need) return null;
    const meets = need.op === "gte" ? years >= need.n : need.op === "gt" ? years > need.n : need.op === "lt" ? years < need.n : years <= need.n;
    return meets ? yes[0] : no[0];
  }
  function yearsAsked(label) {
    const t = String(label || "").toLowerCase();
    const N = "(\\d+(?:\\.\\d+)?)";
    const YRS = "\\s*(?:years?|yrs?)";
    const near = new RegExp(`${N}\\s*\\+?\\s*(?:\\+|or more|and above|or above|plus)?${YRS}|${N}\\s*\\+`);
    if (!near.test(t)) return null;
    let m;
    if (m = t.match(new RegExp(`${N}\\s*\\+`))) return { n: +m[1], op: "gte" };
    if (m = t.match(new RegExp(`${N}${YRS}?\\s*(?:or more|and above|or above|plus)`))) return { n: +m[1], op: "gte" };
    if (m = t.match(new RegExp(`(?:minimum of|minimum|min\\.?|at least)\\s*${N}`))) return { n: +m[1], op: "gte" };
    if (m = t.match(new RegExp(`(?:no more than|not more than|at most|up to|maximum of|max\\.?)\\s*${N}`))) return { n: +m[1], op: "lte" };
    if (m = t.match(new RegExp(`(?:more than|over|greater than|above|in excess of|exceeding)\\s*${N}`))) return { n: +m[1], op: "gt" };
    if (m = t.match(new RegExp(`(?:less than|fewer than|under|below)\\s*${N}`))) return { n: +m[1], op: "lt" };
    if (m = t.match(new RegExp(`${N}${YRS}`))) return { n: +m[1], op: "gte" };
    return null;
  }
  function yearBand(option) {
    const o = String(option || "").toLowerCase();
    if (/\bmonths?\b/.test(o) && !/\b(years?|yrs?)\b/.test(o)) {
      const n2 = (o.match(/\d+(?:\.\d+)?/g) || []).map(Number);
      if (!n2.length) return null;
      return yearBand(o.replace(/\d+(?:\.\d+)?/g, (d) => String(Number(d) / 12)).replace(/months?/g, "years"));
    }
    if (/\bmonths?\b/.test(o)) return null;
    const nums = (o.match(/\d+(?:\.\d+)?/g) || []).map(Number);
    if (!nums.length) {
      return /\b(fresher|no experience|none|entry[- ]level)\b/.test(o) ? { lo: 0, hi: 0 } : null;
    }
    if (nums.length > 2) return null;
    if (nums.length === 2) return nums[0] <= nums[1] ? { lo: nums[0], hi: nums[1] } : null;
    const n = nums[0];
    if (/\b(more than|over|greater than)\b|>/.test(o)) return { lo: n, hi: Infinity, loOpen: true };
    if (/\+|\b(above|or more|plus|at least|minimum)\b/.test(o)) return { lo: n, hi: Infinity };
    if (/\b(less than|under|below|fewer than)\b|</.test(o)) return { lo: 0, hi: n, hiOpen: true };
    if (/\b(up ?to|within|max(imum)?)\b/.test(o)) return { lo: 0, hi: n };
    return { lo: n, hi: n };
  }
  function guardedKey(key) {
    return key === "race_ethnicity" || key === "citizenship_status" || key === "hispanic_latino" || !!EEO_GROUPS[key];
  }
  function coerceChoice(text, row) {
    const options = (row.options || []).map((o) => typeof o === "string" ? o : o.label).filter(Boolean);
    const truthy = /^(yes|true|1|on|checked|i agree|agree|accept)$/i.test(text);
    if (!options.length || options.length === 1 && row.kind === "checkbox") {
      return truthy ? "yes" : null;
    }
    if (row.candidateKey) {
      const picked = pickFromOptions(text, row, options);
      if (picked != null || guardedKey(row.candidateKey)) return picked;
      if (row.candidateKey === "years_of_experience" && yearsYesNo(text, row.label, options) !== void 0) return null;
    }
    const match = bestOptionMatch(text, options);
    if (match) return typeof match === "string" ? match : match.label;
    const polarity = truthy ? /\b(yes|i am|i do|i have)\b/i : /\b(no|not|n['’]t)\b/i;
    const found = options.find((o) => polarity.test(o) && !(truthy && /\b(not|n['’]t)\b/i.test(o)));
    return found || null;
  }
  function shapePhone(text, row) {
    const parts = splitPhone(text);
    if (!parts.dialCode || !parts.national) return parts.e164 || text;
    if (row.hasCountryWidget || wantsNationalNumber(row)) return parts.national;
    const spaced = `${parts.dialCode} ${parts.national}`;
    return phoneFits(spaced, row.hints) ? spaced : parts.e164;
  }
  function fieldsForServer(decisions) {
    const out = [];
    decisions.forEach((d, i) => {
      if (d.action !== ASK && !d.askable && !d.knownEmpty) return;
      if (d.sensitive || d.slot || d.noServer) return;
      if (isNeverFill(d.label)) return;
      if (classifySensitive(d.label, d.employer)) return;
      out.push({
        i,
        // Under a block heading the label alone is ambiguous: "Course/Degree
        // Name" twice, for the highest and the second-highest degree.
        label: d.block ? `${d.label} (${d.block})` : d.label,
        kind: d.kind,
        required: !!d.required,
        sensitive: false,
        // A field we can name but have no value for: recall a saved answer, but
        // never let the model compose one. Enforced on the server as well.
        recallOnly: !!d.knownEmpty,
        compose: !!d.compose,
        documentSlot: null,
        options: (d.options || []).map((o) => typeof o === "string" ? o : o.label).filter(Boolean).slice(0, 300)
      });
    });
    return out;
  }
  function summarize(decisions) {
    const counts = { fill: 0, suggest: 0, ask: 0, profile: 0, document: 0, skip: 0 };
    for (const d of decisions || []) counts[d.action] = (counts[d.action] || 0) + 1;
    return counts;
  }

  // src/autofill/timeline.js
  var SLOW_MS = 3e3;
  var MAX_EVENTS = 80;
  var MAX_KEPT = 80;
  var BURST_MS = 50;
  var ROW_STEPS = /* @__PURE__ */ new Set(["rows redrawn", "row marked"]);
  var MAX_ROW_EVENTS = 20;
  var current = null;
  var finished = [];
  var clean2 = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  function watchRows(el) {
    const doc = el && el.ownerDocument;
    const Observer = globalThis.MutationObserver;
    if (!doc || !doc.body || !Observer) return null;
    const p = globalThis.__tcvFieldProbe;
    const ROW = p && p.OPTION_SEL || '[role="option"]';
    const PILL = '[data-automation-id="selectedItem"]';
    const has = (node, sel) => node.nodeType === 1 && (node.matches(sel) || !!node.querySelector(sel));
    const ownPage = (node) => !(node.closest && node.closest("#tailorcv-sidebar"));
    const observer = new Observer((mutations) => {
      for (const m of mutations) {
        if (m.type === "attributes") {
          if (!ownPage(m.target) || !m.target.matches(ROW)) continue;
          const said = m.target.getAttribute(m.attributeName) || "";
          if (m.attributeName === "aria-label") {
            if (/\bchecked\b/i.test(said) && !/\bnot checked\b/i.test(said)) note("row ticked", clean2(said));
          } else {
            note("row marked", m.attributeName);
          }
          continue;
        }
        if (m.target.nodeType !== 1 || !ownPage(m.target)) continue;
        const added = Array.from(m.addedNodes);
        const pill2 = added.find((n) => has(n, PILL));
        if (pill2) note("answer on field", clean2(pill2.textContent));
        else if (added.concat(Array.from(m.removedNodes)).some((n) => has(n, ROW))) note("rows redrawn");
      }
    });
    try {
      observer.observe(doc.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["aria-label", "aria-selected", "data-automation-selected"]
      });
    } catch (e) {
      return null;
    }
    return observer;
  }
  function beginTimeline(row) {
    if (current) endTimeline("unfinished");
    current = {
      field: clean2(row && row.label).replace(/\s*\*$/, "").slice(0, 70),
      start: Date.now(),
      events: [],
      rowEvents: 0,
      rowHtml: "",
      observer: null
    };
    try {
      current.observer = watchRows(row && row.el);
    } catch (e) {
      current.observer = null;
    }
  }
  function note(step, detail) {
    if (!current || current.events.length >= MAX_EVENTS) return;
    const at = Date.now() - current.start;
    const last = current.events[current.events.length - 1];
    if (ROW_STEPS.has(step)) {
      if (last && last.step === step && at - last.at < BURST_MS) {
        last.at = at;
        last.count = (last.count || 1) + 1;
        return;
      }
      if (current.rowEvents >= MAX_ROW_EVENTS) return;
      current.rowEvents++;
    }
    current.events.push({ at, step, detail: detail == null ? "" : String(detail) });
  }
  function noteWait(name, limitMs, startedAt, ranOut) {
    if (!current) return;
    note(`wait ${name}`, `${Date.now() - startedAt} of ${limitMs} ms${ranOut ? ", RAN OUT" : ""}`);
  }
  function noteClick(node, label) {
    if (!current) return;
    note("click", clean2(label));
    try {
      current.rowHtml = String(node.outerHTML || "").slice(0, 600);
    } catch (e) {
      current.rowHtml = "";
    }
  }
  function summarize2(t) {
    const ev = t.events;
    const clicks = ev.filter((e) => e.step === "click");
    const clickAt = clicks.length ? clicks[clicks.length - 1].at : null;
    let search = null;
    let open = null;
    let resultsAt = null;
    ev.forEach((e, i) => {
      if (open === null && (e.step === "search" || e.step === "wait list" || e.step === "click")) open = e.at;
      if (e.step !== "search") return;
      const done2 = ev.slice(i + 1).find((x) => x.step === "results" || x.step === "search");
      if (done2 && done2.step === "results") {
        search = (search || 0) + (done2.at - e.at);
        if (clickAt === null || done2.at <= clickAt) resultsAt = done2.at;
      }
    });
    const redraws = ev.filter((e) => e.step === "rows redrawn" && resultsAt !== null && e.at >= resultsAt && (clickAt === null || e.at <= clickAt));
    const settle = resultsAt === null ? null : redraws.length ? redraws[redraws.length - 1].at - resultsAt : 0;
    const heldAt = clickAt === null ? null : ev.filter((e) => e.at >= clickAt).find((e) => e.step === "answer on field" || e.step === "held");
    const after = clickAt === null ? null : (heldAt ? heldAt.at : t.totalMs) - clickAt;
    return {
      field: t.field,
      open,
      search,
      settle,
      afterClick: after,
      total: t.totalMs,
      names: ev.filter((e) => e.step === "search").length,
      ranOut: ev.filter((e) => /^wait /.test(e.step) && /RAN OUT/.test(e.detail)).length,
      result: t.outcome
    };
  }
  function timelineText(t) {
    const lines = t.events.map((e) => `  +${e.at} ${e.step}${e.count > 1 ? ` x${e.count}` : ""}${e.detail ? `: ${e.detail}` : ""}`);
    if (t.outcome !== "ok" && t.rowHtml) lines.push(`  row clicked: ${t.rowHtml}`);
    return `[TailorCV] timeline: ${t.field} \u2014 ${t.outcome} in ${t.totalMs} ms
${lines.join("\n")}`;
  }
  function endTimeline(outcome) {
    const t = current;
    if (!t) return;
    current = null;
    try {
      if (t.observer) t.observer.disconnect();
    } catch (e) {
    }
    t.observer = null;
    t.totalMs = Date.now() - t.start;
    t.outcome = outcome || "";
    if (!t.events.length) return;
    if (finished.length < MAX_KEPT) finished.push(t);
    if (t.outcome !== "ok" || t.totalMs >= SLOW_MS) {
      try {
        console.info(timelineText(t));
      } catch (e) {
      }
    }
  }
  function clearTimelines() {
    finished = [];
  }
  function timelinesText() {
    if (!finished.length) return "";
    const ms = (v) => v === null ? "-" : String(v);
    const lines = finished.map(summarize2).map((s) => `${s.result.padEnd(9)} total ${ms(s.total)} | open ${ms(s.open)} | search ${ms(s.search)} (${s.names} name${s.names === 1 ? "" : "s"}) | settle ${ms(s.settle)} | after click ${ms(s.afterClick)} | waits ran out ${s.ranOut} | ${s.field}`);
    return `[TailorCV] dropdown timelines (ms), in fill order:
${lines.join("\n")}`;
  }
  function printTimelines() {
    const text = timelinesText();
    if (text) {
      try {
        console.info(text);
      } catch (e) {
      }
    }
  }

  // src/autofill/write.js
  var probe2 = () => globalThis.__tcvFieldProbe;
  function fire(el, type, init) {
    try {
      el.dispatchEvent(new globalThis.Event(
        type,
        Object.assign({ bubbles: true, composed: type !== "change" }, init || {})
      ));
    } catch (e) {
    }
  }
  function fireKey(el, type, key) {
    try {
      el.dispatchEvent(new globalThis.KeyboardEvent(type, {
        key,
        code: key,
        bubbles: true,
        cancelable: true,
        composed: true,
        keyCode: KEY_CODES[key] || 0,
        which: KEY_CODES[key] || 0
      }));
    } catch (e) {
    }
  }
  var KEY_CODES = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, Tab: 9, Backspace: 8 };
  function pressPointer(el) {
    noteRowPress(el);
    const opts = { bubbles: true, cancelable: true, composed: true, button: 0 };
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      try {
        const Ctor = type.startsWith("pointer") && globalThis.PointerEvent ? globalThis.PointerEvent : globalThis.MouseEvent;
        el.dispatchEvent(new Ctor(type, opts));
      } catch (e) {
        if (type === "click") {
          try {
            el.click();
          } catch (_) {
          }
        }
      }
    }
  }
  function noteRowPress(el) {
    try {
      const p = probe2();
      const row = el.closest && el.closest(`${p && p.OPTION_SEL || '[role="option"]'}, .multiselect-container li`);
      if (row && !isChosenValue(row)) noteClick(row, row.textContent);
    } catch (e) {
    }
  }
  function focus(el) {
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      try {
        el.focus();
      } catch (_) {
      }
    }
  }
  function blur(el) {
    try {
      el.blur();
    } catch (e) {
    }
  }
  function nativeSetter(el) {
    const win = el.ownerDocument && el.ownerDocument.defaultView || globalThis;
    const protoFor = () => {
      const tag = (el.tagName || "").toLowerCase();
      if (tag === "textarea") return win.HTMLTextAreaElement && win.HTMLTextAreaElement.prototype;
      if (tag === "select") return win.HTMLSelectElement && win.HTMLSelectElement.prototype;
      return win.HTMLInputElement && win.HTMLInputElement.prototype;
    };
    const proto = protoFor();
    if (!proto) return null;
    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    return desc && desc.set ? desc.set : null;
  }
  function writeValue(el, value) {
    const setter = nativeSetter(el);
    if (setter) {
      try {
        setter.call(el, value);
        return true;
      } catch (e) {
      }
    }
    try {
      el.value = value;
      return true;
    } catch (e) {
      return false;
    }
  }
  function setText(el, value, opts) {
    if (!el) return false;
    const wantBlur = !opts || opts.blur !== false;
    focus(el);
    if (String(el.value || "") !== "") {
      writeValue(el, "");
      fire(el, "input");
    }
    const ok = writeValue(el, value);
    fire(el, "input");
    fire(el, "change");
    if (wantBlur) blur(el);
    return ok;
  }
  async function typeText(el, value, delay) {
    if (!el) return false;
    focus(el);
    writeValue(el, "");
    fire(el, "input");
    const text = String(value || "");
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      fireKey(el, "keydown", ch);
      writeValue(el, text.slice(0, i + 1));
      try {
        el.dispatchEvent(new globalThis.InputEvent("input", {
          bubbles: true,
          data: ch,
          inputType: "insertText"
        }));
      } catch (e) {
        fire(el, "input");
      }
      fireKey(el, "keyup", ch);
      if (delay) await sleep(delay);
    }
    return true;
  }
  function setContentEditable(el, value) {
    if (!el) return false;
    focus(el);
    let ok = false;
    try {
      const doc = el.ownerDocument;
      const sel = doc.defaultView.getSelection();
      const range = doc.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
      ok = doc.execCommand("insertText", false, String(value));
    } catch (e) {
      ok = false;
    }
    if (!ok) {
      try {
        el.textContent = String(value);
        ok = true;
      } catch (e) {
        ok = false;
      }
      fire(el, "input");
    }
    fire(el, "change");
    blur(el);
    return ok;
  }
  function setSelect(el, value) {
    if (!el || !el.options) return false;
    const options = Array.prototype.slice.call(el.options).map((o) => ({
      value: o.value,
      label: (o.textContent || "").replace(/\s+/g, " ").trim(),
      node: o
    }));
    const match = bestOptionMatch(value, options);
    if (!match) return false;
    focus(el);
    if (el.multiple) {
      match.node.selected = true;
    } else {
      if (!writeValue(el, match.value)) return false;
      try {
        el.selectedIndex = match.node.index;
      } catch (e) {
      }
    }
    fire(el, "input");
    fire(el, "change");
    blur(el);
    return true;
  }
  function hasRealOptions(el) {
    if (!el || (el.tagName || "").toLowerCase() !== "select" || !el.options) return false;
    return Array.prototype.some.call(el.options, (o) => {
      const label = (o.textContent || "").replace(/\s+/g, " ").trim();
      return label && !isPlaceholderOption(label);
    });
  }
  function setChoice(row, value) {
    const buttons = (row.members || []).filter((el) => el && el.isConnected);
    const labels = buttons.map((b) => (b.textContent || "").replace(/\s+/g, " ").trim());
    const match = bestOptionMatch(value, labels);
    const target = match != null ? buttons[labels.indexOf(match)] : null;
    if (!target) return false;
    if (isChoiceSelected(target)) return true;
    scrollIntoView(target);
    focus(target);
    pressPointer(target);
    return isChoiceSelected(target);
  }
  function setCheckable(row, value) {
    const members = (row.members || []).filter((el) => el && el.isConnected);
    if (!members.length) return false;
    const p = probe2();
    let target = null;
    if (members.length === 1 && row.kind === "checkbox") {
      const plain = (s) => String(s || "").replace(/\*+\s*$/, "").replace(/\s+/g, " ").trim().toLowerCase();
      const own = [row.optionLabel, row.label, p && p.labelFor(members[0])].map(plain).filter(Boolean);
      const truthy = /^(yes|true|1|on|checked|i agree|agree|accept)$/i.test(String(value)) || own.includes(plain(value));
      if (!truthy) return false;
      target = members[0];
    } else {
      const labelled = members.map((el) => ({
        el,
        label: p && p.labelFor(el) || el.value || ""
      }));
      const match = bestOptionMatch(value, labelled.map((x) => x.label));
      if (match) {
        const found = labelled.find((x) => x.label === match);
        target = found && found.el;
      }
      if (!target) {
        const byValue = members.find((el) => commitMatches(value, el.value || ""));
        target = byValue || null;
      }
    }
    if (!target) return false;
    if (target.checked) return true;
    scrollIntoView(target);
    focus(target);
    pressPointer(target);
    if (!target.checked) {
      try {
        target.checked = true;
      } catch (e) {
        return false;
      }
      fire(target, "input");
      fire(target, "change");
    }
    return !!target.checked;
  }
  function dedupe(list) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const v of list) {
      const t = String(v == null ? "" : v).trim();
      if (!t || seen.has(t.toLowerCase())) continue;
      seen.add(t.toLowerCase());
      out.push(t);
    }
    return out;
  }
  function searchToken(value) {
    const text = String(value == null ? "" : value).trim();
    const head = text.split(",")[0].trim();
    return head.length >= 2 ? head : text;
  }
  async function commitCombobox(row, value, candidates, readFirst, drill, place, searchOnly) {
    const el = row.el;
    if (!el) return false;
    if (searchOnly) {
      candidates = [];
      readFirst = null;
      drill = null;
      place = null;
    }
    const shapes = dedupe([value].concat(candidates || []));
    const city = place && place.city && namesPlace(place.city, value) ? place.city : "";
    const usable = (nodes) => city ? nodes.filter((n) => placeRowOk(city, shapes, optionLabel(n))) : nodes;
    const offers = (nodes) => city ? nodes.some((n) => namesPlace(city, optionLabel(n))) : listOffersAny(shapes, nodes);
    const current2 = row.value || "";
    if (current2 && looksLikeDecline(value) && !looksLikeDecline(current2)) return true;
    const isButton = (el.tagName || "").toLowerCase() === "button";
    try {
      scrollIntoView(el);
      dismissListbox(el);
      openWidget(row);
      await sleep(TIMING.settleMs);
      note("opened");
      let options = [];
      if (readFirst && !isButton) options = await waitForOpenedList(el);
      if (options.length) {
      } else if (isButton) {
        options = await waitForOpenedList(el);
      } else {
        const input = typableInput(row) || el;
        const queries = dedupe(shapes.map(searchToken)).slice(0, 4);
        row.searchTrace = [];
        const p = probe2();
        const wdPrompt = !!(p && p.workdayMultiselect && p.workdayMultiselect(input));
        for (const query of queries) {
          note("search", `"${query}"`);
          setText(input, query, { blur: false });
          focus(input);
          if (wdPrompt) {
            fireKey(input, "keydown", "Enter");
            fireKey(input, "keyup", "Enter");
            const isSet = () => shapes.some((s) => committed(row, s));
            options = await waitForPromptResults(el, shapes, isSet);
            row.searchTrace.push(Object.assign(searchStep(query, input, el, options), { searchedWithEnter: true }));
            if (isSet()) return true;
            if (options.length && offers(options)) break;
            continue;
          }
          options = await waitForOptions2(el, TIMING.optionWaitMs);
          options = await waitOutLoading(el, shapes, options);
          if (!options.length && listStillLoading(el.ownerDocument || globalThis.document, el)) {
            row.searchTrace.push(Object.assign(searchStep(query, input, el, options), { stillLoading: true }));
            break;
          }
          if (!options.length || !offers(options)) {
            await typeText(input, query, 8);
            options = await waitForMatchingOptions(
              el,
              shapes,
              picklistButton(el) ? TIMING.remoteSearchMs : TIMING.optionWaitMs * 2
            );
            options = await waitOutLoading(el, shapes, options);
          }
          if (!options.length && !searchOnly) {
            fireKey(input, "keydown", "Enter");
            fireKey(input, "keyup", "Enter");
            options = await waitForOptions2(el, TIMING.optionWaitMs);
          }
          row.searchTrace.push(searchStep(query, input, el, options));
          if (options.length && offers(options)) break;
        }
        if (city && !wdPrompt && !offers(options)) {
          note("search", `"${city}" again, longer wait`);
          await typeText(input, city, 8);
          options = await waitForMatchingOptions(el, [city], TIMING.remoteSearchMs);
          row.searchTrace.push(searchStep(city, input, el, options));
        }
      }
      options = usable(options);
      if (searchOnly) return await commitOwnRow(row, value, searchOnly.own || [], options);
      if (readFirst) {
        let labels = options.map((n) => optionLabel(n));
        let pick = pickReadFirst(readFirst, labels, isButton);
        if (!pick && !isButton && isWorkdayPrompt(el)) {
          const found = await waitForReadFirstPick(el, readFirst, options, TIMING.optionWaitMs * 3);
          if (found) ({ options, labels, pick } = found);
        }
        if (!pick && !isButton && picklistButton(el)) {
          const input = typableInput(row) || el;
          const entry = readFirst.key === "degree" ? degreeEntry(readFirst.stored) : null;
          const words = [readFirst.stored].concat(entry ? entry.spellings : shapes);
          for (const query of dedupe(words.map(searchToken)).slice(0, 12)) {
            const before = visibleOptionNodes2(el.ownerDocument || globalThis.document, el);
            await typeText(input, query, 8);
            const found = await waitForReadFirstPick(el, readFirst, before);
            if (found) {
              ({ options, labels, pick } = found);
              break;
            }
          }
        }
        if (!pick) {
          if (labels.length) readFirst.labels = labels;
          reportDropdownFailure(row, value, options);
          return false;
        }
        readFirst.picked = pick;
        readFirst.labels = labels;
        if (readFirst.key === "saved") readFirst.variant = pickSavedVariant(readFirst.entry, labels);
        const node = options[labels.indexOf(pick)];
        if (!(node.getAttribute && node.getAttribute("data-automation-selected") === "true")) {
          try {
            node.scrollIntoView({ block: "nearest" });
          } catch (e) {
          }
          pressPointer(rowClickTarget(node, pick));
        }
        return settlesTo(row, [pick].concat(shapes));
      }
      for (const shape of options.length ? shapes : []) {
        const before = options.map((n) => optionLabel(n));
        if (!await clickMatchingOption(el, shape, options)) continue;
        if (drill && isWorkdayPrompt(el)) {
          const drilled = await drillDown(row, el, shapes, drill, before);
          if (drilled !== null) return drilled;
        }
        if (await settlesTo(row, shapes)) return true;
        break;
      }
      if (!isButton && highlightedMatches(el, shapes, city)) {
        const input = typableInput(row) || el;
        fireKey(input, "keydown", "Enter");
        fireKey(input, "keyup", "Enter");
        await sleep(TIMING.settleMs);
        if (committed(row, value)) return true;
      }
      reportDropdownFailure(row, value, options);
      return false;
    } catch (e) {
      return false;
    } finally {
      dismissListbox(row.el);
    }
  }
  function ownRowIndex(value, own, labels) {
    const norm3 = (s) => normalizeOptionText(s);
    const words = (s) => norm3(s).split(" ").filter(Boolean);
    const want = norm3(value);
    const exact2 = want ? labels.findIndex((l) => norm3(l) === want) : -1;
    if (exact2 >= 0) return exact2;
    const mine = (own || []).map(norm3).filter(Boolean);
    for (const o of mine) {
      const i = labels.findIndex((l) => norm3(l) === o);
      if (i >= 0) return i;
    }
    const holding = [];
    labels.forEach((l, i) => {
      const got = new Set(words(l));
      if (mine.some((o) => o.split(" ").every((t) => got.has(t)))) holding.push(i);
    });
    if (holding.length) return holding.length === 1 ? holding[0] : -1;
    if (/^others?\b/.test(want)) {
      const others = [];
      labels.forEach((l, i) => {
        if (/^others?\b/.test(norm3(l))) others.push(i);
      });
      if (others.length === 1) return others[0];
    }
    return -1;
  }
  async function commitOwnRow(row, value, own, options) {
    const labels = options.map((n) => optionLabel(n));
    const i = ownRowIndex(value, own, labels);
    if (i < 0) {
      note("no row of theirs", `"${value}" listed ${labels.length}`);
      reportDropdownFailure(row, value, options);
      try {
        setText(typableInput(row) || row.el, "", { blur: false });
      } catch (e) {
      }
      return false;
    }
    const node = options[i];
    try {
      node.scrollIntoView({ block: "nearest" });
    } catch (e) {
    }
    pressPointer(rowClickTarget(node, labels[i]));
    if (await settlesTo(row, [labels[i]])) return true;
    reportDropdownFailure(row, value, options);
    return false;
  }
  function multiselectWidget(el) {
    if (!el || (el.tagName || "").toLowerCase() !== "select") return null;
    const wrap = el.closest && el.closest(".multiselect, .multi-select") || el.parentElement;
    const menu = wrap && wrap.querySelector(".multiselect-container");
    if (!menu) return null;
    const button = wrap.querySelector("button.multiselect") || wrap.querySelector("button.dropdown-toggle") || wrap.querySelector("button");
    return { button, menu, search: menu.querySelector(".singleselect-search, .multiselect-search") };
  }
  function multiselectOpen({ button, menu }) {
    const parent = menu.parentElement;
    return menu.offsetHeight > 0 || menu.classList.contains("show") || parent && parent.classList.contains("open") || button && button.getAttribute("aria-expanded") === "true";
  }
  function multiselectRows(menu) {
    return Array.from(menu.querySelectorAll("li a label")).filter((label) => {
      const radio = label.querySelector("input");
      return !!(radio && String(radio.value || "").trim()) && isNodeDrawn(label);
    });
  }
  var MULTISELECT_SETTLED_MS = 800;
  async function commitMultiselect(row, value, candidates, readFirst, fromProfile) {
    const widget = multiselectWidget(row.el);
    const { button, menu, search } = widget;
    const shapes = dedupe([value].concat(candidates || []).concat(searchToken(value)));
    const pickIn = (labels) => {
      if (readFirst) return pickReadFirst(readFirst, labels);
      for (const shape of shapes) {
        const i = promptResultFor(shape, labels);
        if (i >= 0) return labels[i];
      }
      return null;
    };
    const labelsOf = (rows2) => rows2.map((n) => optionLabel(n));
    let rows = [];
    try {
      scrollIntoView(button || row.el);
      if (button && !multiselectOpen(widget)) pressPointer(button);
      await sleep(TIMING.settleMs);
      const whole = searchToken(value);
      const first = whole.split(/\s+/)[0];
      const queries = search ? dedupe([whole].concat(first.length >= 3 ? [first] : [])) : [""];
      for (const query of queries) {
        const typedOver = labelsOf(multiselectRows(menu)).join("|");
        if (search) note("search", `"${query}"`);
        if (search) await typeText(search, query, 8);
        const deadline = Date.now() + TIMING.remoteSearchMs;
        let answered = !search;
        let seen = typedOver;
        let changedAt = Date.now();
        for (; ; ) {
          rows = multiselectRows(menu);
          const labels = labelsOf(rows);
          const pick = rows.length ? pickIn(labels) : null;
          if (pick) {
            note("results", `${rows.length} rows, answer among them`);
            if (readFirst) {
              readFirst.picked = pick;
              readFirst.labels = labels;
            }
            const node = rows[labels.indexOf(pick)];
            try {
              node.scrollIntoView({ block: "nearest" });
            } catch (e) {
            }
            pressPointer(node);
            return await settlesTo(row, [pick].concat(shapes)) ? pick : null;
          }
          const now2 = labels.join("|");
          if (now2 !== seen) {
            seen = now2;
            changedAt = Date.now();
            answered = true;
          }
          if (Date.now() >= deadline || answered && Date.now() - changedAt >= MULTISELECT_SETTLED_MS) {
            note("results", `${rows.length} rows${Date.now() >= deadline ? ", wait RAN OUT" : ""}`);
            break;
          }
          await sleep(100);
        }
        if (rows.length) break;
      }
      if (!readFirst) {
        for (const shape of shapes) {
          const near = rows.filter((n) => sharesWord(shape, optionLabel(n)));
          if (!near.length || !await clickMatchingOption(row.el, shape, near)) continue;
          if (await settlesTo(row, labelsOf(near))) {
            const now2 = reprobe(row);
            return now2 && now2.value || labelsOf(near)[0];
          }
          return null;
        }
        if (fromProfile) {
          const before = labelsOf(multiselectRows(menu)).join("|");
          if (search) await typeText(search, "Other", 8);
          const deadline = Date.now() + TIMING.remoteSearchMs;
          let answered = !search;
          let seen = before;
          let changedAt = Date.now();
          for (; ; ) {
            rows = multiselectRows(menu);
            const now2 = labelsOf(rows).join("|");
            if (now2 !== seen) {
              seen = now2;
              changedAt = Date.now();
              answered = true;
            }
            if (Date.now() >= deadline || answered && Date.now() - changedAt >= MULTISELECT_SETTLED_MS) break;
            await sleep(100);
          }
          const others = rows.filter((n) => /^others?$/i.test((n.textContent || "").trim()));
          if (others.length === 1) {
            const label = labelsOf(others)[0];
            try {
              others[0].scrollIntoView({ block: "nearest" });
            } catch (e) {
            }
            pressPointer(others[0]);
            return await settlesTo(row, [label]) ? label : null;
          }
        }
      }
      if (search) setText(search, "", { blur: false });
      reportDropdownFailure(row, value, rows);
      return null;
    } catch (e) {
      return null;
    } finally {
      if (button && multiselectOpen(widget)) pressPointer(button);
    }
  }
  function searchStep(query, input, el, options) {
    note("results", `${(options || []).length} rows: ${(options || []).slice(0, 4).map((n) => optionLabel(n)).join(" | ")}`);
    const doc = el.ownerDocument || globalThis.document;
    let cells = 0;
    try {
      cells = doc.querySelectorAll('[role="gridcell"], [role="option"]').length;
    } catch (e) {
      cells = -1;
    }
    return {
      typed: query,
      boxNowHolds: input ? String(input.value || "") : "",
      stillOnPage: !!el.isConnected,
      listOpen: el.getAttribute ? el.getAttribute("aria-expanded") : null,
      optionsMatched: (options || []).length,
      rowsOnPage: cells,
      rowsSkipped: (options || []).length ? void 0 : rowsRejected(doc),
      firstOffered: (options || []).slice(0, 5).map((n) => optionLabel(n)),
      // More of what this search listed, for the resume pass's model (run.js
      // searchesTried): a type-to-search box has no other list to show it.
      offered: (options || []).slice(0, 15).map((n) => optionLabel(n)).filter(Boolean)
    };
  }
  function reportDropdownFailure(row, value, options) {
    try {
      row.seenOptions = (options || []).map((n) => optionLabel(n)).filter(Boolean).slice(0, 200);
    } catch (e) {
    }
    try {
      const after = reprobe(row);
      const el = row.el;
      console.groupCollapsed(
        `%c[TailorCV] dropdown did not commit: ${row.label}`,
        "color:#b91c1c;font-weight:700"
      );
      console.log("wanted  :", value);
      console.log("control :", el && el.outerHTML ? el.outerHTML.slice(0, 400) : el);
      console.log("options seen:", (options || []).map((n) => optionLabel(n)).slice(0, 30));
      console.log(
        "option markup (first):",
        options && options[0] && options[0].outerHTML ? options[0].outerHTML.slice(0, 400) : "(none)"
      );
      console.log("field now reads:", after);
      console.log("report: " + JSON.stringify({
        field: row.label,
        stillOnPage: !!(el && el.isConnected),
        boxHolds: el ? String(el.value || "") : "",
        steps: row.searchTrace || [],
        fieldNow: after ? { filled: after.filled, value: after.value, invalid: after.invalid } : null
      }));
      console.groupEnd();
    } catch (e) {
    }
  }
  function openWidget(row) {
    const p = probe2();
    const el = row.el;
    const role = el.getAttribute && el.getAttribute("role");
    const isButton = (el.tagName || "").toLowerCase() === "button";
    let target = el;
    const wrap = p && p.rsContainer(el) || el.parentElement;
    if (role !== "combobox" && !isButton) {
      if (wrap) {
        let ctl = null;
        try {
          ctl = wrap.querySelector('[role="combobox"], [role="button"], [class*="control"], [class*="toggle"]');
        } catch (e) {
          ctl = null;
        }
        target = ctl || el;
      }
    } else if (role === "combobox" && wrap) {
      const ctl = controlAncestor(el);
      if (ctl && ctl.contains(el) && (!wrap || wrap.contains(ctl) || ctl.contains(wrap))) target = ctl;
      const sf = picklistButton(el);
      if (sf) target = sf;
    }
    focus(target);
    pressPointer(target);
    if (target !== el) focus(el);
  }
  function typableInput(row) {
    const el = row.el;
    const tag = (el.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea") return el;
    const p = probe2();
    const wrap = p && p.rsContainer(el) || el.parentElement;
    if (!wrap) return null;
    try {
      return wrap.querySelector('input:not([type="hidden"]), textarea');
    } catch (e) {
      return null;
    }
  }
  function visibleOptionNodes2(doc, el) {
    const p = probe2();
    const nodes = p && p.optionNodes ? p.optionNodes(doc) : [];
    const onScreen = isWorkdayPrompt(el) ? isNodeDrawn : isNodeVisible;
    const shown = nodes.filter((n) => (n.textContent || "").trim() && onScreen(n) && !isChosenValue(n) && !isBlankOption(n) && !(n.getAttribute && n.getAttribute("aria-disabled") === "true"));
    return el ? ownOptions(doc, el, shown) : shown;
  }
  function isWorkdayPrompt(el) {
    if (!el) return false;
    const p = probe2();
    try {
      if (p && p.workdayMultiselect && p.workdayMultiselect(el)) return true;
      return !!(el.querySelector && el.querySelector('[data-automation-id="multiselectInputContainer"]'));
    } catch (e) {
      return false;
    }
  }
  function rowsRejected(doc) {
    const p = probe2();
    const nodes = p && p.optionNodes ? p.optionNodes(doc) : [];
    const counts = {};
    for (const n of nodes) {
      const why = !(n.textContent || "").trim() ? "empty" : isChosenValue(n) ? "chosen" : n.getAttribute && n.getAttribute("aria-disabled") === "true" ? "disabled" : hiddenReason(n) || "taken-or-not-own";
      counts[why] = (counts[why] || 0) + 1;
    }
    return counts;
  }
  async function waitForOpenedList(el) {
    const nodes = await waitForOptions2(el, TIMING.optionWaitMs);
    if (nodes.length || !isExpanded(el)) return nodes;
    return waitForOptions2(el, TIMING.remoteSearchMs);
  }
  function isExpanded(el) {
    for (let n = el, i = 0; n && i < 3; n = n.parentElement, i++) {
      if (n.getAttribute && n.getAttribute("aria-expanded") === "true") return true;
    }
    return false;
  }
  function waitForOptions2(el, timeout) {
    return new Promise((resolve2) => {
      const doc = el.ownerDocument || globalThis.document;
      const startedAt = Date.now();
      const immediate = visibleOptionNodes2(doc, el);
      if (immediate.length) {
        noteWait("list", timeout, startedAt, false);
        resolve2(immediate);
        return;
      }
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        try {
          obs.disconnect();
        } catch (e) {
        }
        clearTimeout(timer);
        const nodes = visibleOptionNodes2(doc, el);
        noteWait("list", timeout, startedAt, !nodes.length);
        resolve2(nodes);
      };
      const obs = new globalThis.MutationObserver(() => {
        if (visibleOptionNodes2(doc, el).length) finish();
      });
      try {
        obs.observe(doc.body, { childList: true, subtree: true });
      } catch (e) {
      }
      const timer = setTimeout(finish, timeout);
    });
  }
  async function waitOutLoading(el, shapes, options) {
    const doc = el.ownerDocument || globalThis.document;
    const deadline = Date.now() + TIMING.remoteSearchMs;
    let nodes = options || [];
    while ((!nodes.length || !listOffersAny(shapes, nodes)) && listStillLoading(doc, el) && Date.now() < deadline) {
      await sleep(100);
      nodes = visibleOptionNodes2(doc, el);
    }
    return nodes.length ? nodes : visibleOptionNodes2(doc, el);
  }
  var LOADING_TEXT_RE = /^\s*(loading|searching)\b[.…\s]*$/i;
  function listStillLoading(doc, el) {
    let id = "";
    for (let n = el, i = 0; n && i < 4 && !id; n = n.parentElement, i++) {
      id = (n.getAttribute && (n.getAttribute("aria-controls") || n.getAttribute("aria-owns")) || "").split(/\s+/)[0];
    }
    if (!id) return false;
    let list = null;
    try {
      list = doc.getElementById(id);
    } catch (e) {
      list = null;
    }
    if (!list) return false;
    try {
      if (list.matches('[aria-busy="true"], [data-loading]') || list.querySelector('[aria-busy="true"], [data-loading], [role="progressbar"]')) return true;
    } catch (e) {
      return false;
    }
    return LOADING_TEXT_RE.test(list.textContent || "");
  }
  async function waitForReadFirstPick(el, readFirst, before, ms) {
    const doc = el.ownerDocument || globalThis.document;
    const limit = ms == null ? TIMING.remoteSearchMs : ms;
    const startedAt = Date.now();
    const deadline = startedAt + limit;
    const stale = new Set(before || []);
    let answeredAt = 0;
    for (; ; ) {
      const options = visibleOptionNodes2(doc, el);
      const labels = options.map((n) => optionLabel(n));
      const pick = options.length ? pickReadFirst(readFirst, labels) : null;
      if (pick) {
        noteWait("answer in the list", limit, startedAt, false);
        return { options, labels, pick };
      }
      if (!answeredAt && (options.some((n) => !stale.has(n)) || stale.size && [...stale].every((n) => !n.isConnected))) answeredAt = Date.now();
      if (Date.now() >= deadline || answeredAt && Date.now() - answeredAt > TIMING.settleMs + 300) {
        noteWait("answer in the list", limit, startedAt, Date.now() >= deadline);
        return null;
      }
      await sleep(100);
    }
  }
  async function waitForMatchingOptions(el, shapes, timeout) {
    const doc = el.ownerDocument || globalThis.document;
    const startedAt = Date.now();
    const deadline = startedAt + timeout;
    let nodes = [];
    for (; ; ) {
      nodes = visibleOptionNodes2(doc, el);
      if (nodes.length && listOffersAny(shapes, nodes)) {
        noteWait("matching rows", timeout, startedAt, false);
        return nodes;
      }
      if (Date.now() >= deadline) {
        noteWait("matching rows", timeout, startedAt, true);
        return nodes;
      }
      await sleep(100);
    }
  }
  function highlightedMatches(el, shapes, city) {
    const doc = el.ownerDocument || globalThis.document;
    let hl = null;
    const active = el.getAttribute && el.getAttribute("aria-activedescendant") || "";
    if (active) {
      try {
        hl = doc.getElementById(active);
      } catch (e) {
        hl = null;
      }
    }
    if (!hl) {
      hl = visibleOptionNodes2(doc, el).find((n) => n.getAttribute("aria-selected") === "true" || /(^|[\s_-])(focused|highlighted|active|hover)($|[\s_-])/i.test(String(n.className || "")));
    }
    if (!hl) return false;
    const text = optionLabel(hl);
    if (city && !placeRowOk(city, shapes, text)) return false;
    return shapes.some((sh) => commitMatches(sh, text));
  }
  function namesPlace(city, text) {
    const want = normalizeOptionText(city).split(" ").filter(Boolean);
    const got = new Set(normalizeOptionText(text).split(" ").filter(Boolean));
    return want.length > 0 && want.every((w) => got.has(w));
  }
  function placeRowOk(city, shapes, label) {
    if (namesPlace(city, label)) return true;
    const row = normalizeOptionText(label);
    return !!row && shapes.some((sh) => normalizeOptionText(sh) === row);
  }
  function listOffersAny(shapes, nodes) {
    const labels = nodes.map((n) => optionLabel(n));
    return shapes.some((sh) => {
      if (isStrictCountry(sh, labels)) return !!countryOption(countryOf(sh), labels);
      return labels.some((t) => commitMatches(sh, t)) || !inPagedList(nodes) && bestOptionMatch(sh, labels) != null;
    });
  }
  function inPagedList(nodes) {
    return nodes.some((n) => n.closest && n.closest('[id$="_listSelect"]') || /\bsf-list-item\b/.test(String(n.className || "")));
  }
  function isStrictCountry(value, labels) {
    const country = countryOf(value);
    if (!country) return false;
    return countryShare(labels) >= 0.5 || normalizeOptionText(value) !== normalizeOptionText(country);
  }
  async function clickMatchingOption(el, value, nodes) {
    const labels = nodes.map((n) => optionLabel(n));
    const want = normalizeOptionText(value);
    let idx = want ? labels.findIndex((t) => normalizeOptionText(t) === want) : -1;
    if (idx < 0 && isStrictCountry(value, labels)) {
      const pick = countryOption(countryOf(value), labels);
      idx = pick == null ? -1 : labels.indexOf(pick);
      if (idx < 0) return false;
    }
    if (idx < 0) idx = labels.findIndex((t) => commitMatches(value, t));
    if (idx < 0 && inPagedList(nodes)) return false;
    if (idx < 0) {
      const best = bestOptionMatch(value, labels);
      idx = best == null ? -1 : labels.indexOf(best);
    }
    if (idx < 0) return false;
    const target = rowClickTarget(nodes[idx], labels[idx]);
    try {
      target.scrollIntoView({ block: "nearest" });
    } catch (e) {
    }
    pressPointer(target);
    return true;
  }
  function rowClickTarget(node, label) {
    let target = node;
    const WD_ROW = '[data-automation-id="promptOption"], [data-automation-id="promptLeafNode"]';
    let workdayRow = false;
    try {
      workdayRow = node.matches(WD_ROW) || !!node.querySelector(WD_ROW);
    } catch (e) {
      workdayRow = false;
    }
    if (workdayRow) {
      for (const d of node.querySelectorAll("*")) {
        if (optionLabel(d) === label) target = d;
      }
    }
    return target;
  }
  async function waitForPromptResults(el, shapes, done2, opts) {
    const doc = el.ownerDocument || globalThis.document;
    const start = Date.now();
    const limit = Math.max(TIMING.remoteSearchMs, TIMING.optionWaitMs * 2);
    const deadline = start + limit;
    const pick = opts && opts.pick || promptResultFor;
    const stale = opts && opts.staleSig || "";
    const STALE_TRUST_MS = 2500;
    const offers = (nodes) => {
      const labels = nodes.map((n) => optionLabel(n));
      if (stale && labels.join("\n") === stale && Date.now() - start < STALE_TRUST_MS) return false;
      return shapes.some((s) => pick(s, labels) >= 0);
    };
    for (; ; ) {
      if (done2 && done2()) {
        noteWait("search results", limit, start, false);
        return [];
      }
      const nodes = visibleOptionNodes2(doc, el);
      if (nodes.length && offers(nodes)) {
        noteWait("search results", limit, start, false);
        return nodes;
      }
      if (Date.now() - start > 1500 && saysNoItems(doc)) {
        note("no items");
        noteWait("search results", limit, start, false);
        return nodes;
      }
      if (Date.now() >= deadline) {
        noteWait("search results", limit, start, true);
        return nodes;
      }
      await sleep(100);
    }
  }
  function saysNoItems(doc) {
    const roots = Array.from(doc.querySelectorAll('[data-automation-id="activeListContainer"], [role="listbox"]'));
    return roots.some((root) => {
      const walker = doc.createTreeWalker(
        root,
        4
        /* NodeFilter.SHOW_TEXT */
      );
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (/^\s*no (items|results|matches)( found)?\.?\s*$/i.test(n.nodeValue || "") && isNodeVisible(n.parentElement)) return true;
      }
      return false;
    });
  }
  function promptPills(row) {
    const p = probe2();
    const box = p && p.workdayMultiselect && p.workdayMultiselect(typableInput(row) || row.el);
    if (!box) return [];
    return Array.from(box.querySelectorAll('[data-automation-id="selectedItem"]')).map((n) => optionLabel(n)).filter(Boolean);
  }
  function promptResultFor(want, labels) {
    const exact2 = normalizeOptionText(want);
    let idx = labels.findIndex((t) => normalizeOptionText(t) === exact2);
    if (idx < 0) idx = labels.findIndex((t) => commitMatches(want, t));
    return idx;
  }
  function skillResultFor(want, labels) {
    const norm3 = (s) => normalizeOptionText(s);
    const bare = (s) => norm3(String(s || "").replace(/\([^)]*\)/g, " "));
    const notes = (s) => (String(s || "").match(/\(([^)]*)\)/g) || []).map((n) => norm3(n.slice(1, -1)));
    const w = norm3(want), wBare = bare(want);
    if (!w) return -1;
    const tests = [
      (t) => norm3(t) === w,
      (t) => bare(t) === w,
      (t) => notes(t).includes(w),
      (t) => !!wBare && (bare(t) === wBare || norm3(t) === wBare)
    ];
    for (const test of tests) {
      const idx = labels.findIndex(test);
      if (idx >= 0) return idx;
    }
    return -1;
  }
  async function commitPromptMulti(row, values) {
    const el = row.el;
    const input = typableInput(row) || el;
    const out = { added: [], already: [], missing: [], pills: [] };
    const shown = () => promptPills(row);
    const has = (pills, skill) => pills.some((t) => skillResultFor(skill, [t]) === 0);
    const writeSearch = (text) => {
      focus(input);
      writeValue(input, text);
      fire(input, "input");
    };
    const pillWaitMs = Math.max(TIMING.commitWaitMs * 2, 300);
    const addOne = async (skill) => {
      note("search", `"${skill}"`);
      const before = visibleOptionNodes2(el.ownerDocument || globalThis.document, el).map((n) => optionLabel(n)).join("\n");
      writeSearch(skill);
      fireKey(input, "keydown", "Enter");
      fireKey(input, "keyup", "Enter");
      const options = await waitForPromptResults(el, [skill], null, { staleSig: before, pick: skillResultFor });
      const labels = options.map((n) => optionLabel(n));
      note("results", `${labels.length} rows`);
      const idx = skillResultFor(skill, labels);
      if (idx < 0) return "missing";
      const label = labels[idx];
      if (shown().includes(label)) return "already";
      await sleep(Math.max(TIMING.settleMs, 150));
      const rowNow = () => visibleOptionNodes2(el.ownerDocument || globalThis.document, el).find((n) => optionLabel(n) === label) || null;
      const press2 = (node2) => {
        let target = node2;
        for (const d of node2.querySelectorAll("*")) {
          if (optionLabel(d) === label) target = d;
        }
        try {
          target.scrollIntoView({ block: "nearest" });
        } catch (e) {
        }
        pressPointer(target);
      };
      const ticked = (node2) => !!node2 && (node2.getAttribute("aria-selected") === "true" || node2.getAttribute("aria-checked") === "true" || !!node2.querySelector('input:checked, [aria-checked="true"]'));
      let node = rowNow() || options[idx];
      press2(node);
      const deadline = Date.now() + pillWaitMs;
      let retried = false;
      while (!has(shown(), skill) && Date.now() < deadline) {
        await sleep(100);
        if (!retried && Date.now() > deadline - pillWaitMs / 2) {
          retried = true;
          const again = rowNow();
          if (again && !ticked(again) && !has(shown(), skill)) {
            node = again;
            press2(again);
          }
        }
      }
      if (has(shown(), skill)) return "added";
      try {
        console.info(`[TailorCV] skills: clicked "${label}" but no pill appeared \u2014 row was ${node && node.isConnected ? "on the page" : "gone"}: ` + String(node && node.outerHTML || "").slice(0, 400));
      } catch (e) {
      }
      return "missing";
    };
    try {
      scrollIntoView(input);
      openWidget(row);
      await sleep(TIMING.settleMs);
      for (const skill of values) {
        if (has(shown(), skill)) {
          out.already.push(skill);
          continue;
        }
        out[await addOne(skill)].push(skill);
      }
      const lost = out.added.concat(out.already).filter((s) => !has(shown(), s));
      for (const skill of lost) {
        console.info(`[TailorCV] skills: "${skill}" disappeared \u2014 adding it again`);
        if (await addOne(skill) !== "added") {
          for (const list of [out.added, out.already]) {
            const i = list.indexOf(skill);
            if (i >= 0) list.splice(i, 1);
          }
          out.missing.push(skill);
        }
      }
    } catch (e) {
    } finally {
      try {
        writeSearch("");
      } catch (e) {
      }
      dismissListbox(el);
    }
    out.pills = shown();
    console.info(`[TailorCV] skills: added ${out.added.length}, already there ${out.already.length}` + (out.missing.length ? `, not offered: ${out.missing.join(", ")}` : ""));
    return out;
  }
  async function drillDown(row, el, shapes, drill, before) {
    const doc = el.ownerDocument || globalThis.document;
    const isSet = () => shapes.some((s) => committed(row, s));
    const was = new Set(before);
    const limit = Math.max(TIMING.commitWaitMs, 300);
    const startedAt = Date.now();
    const deadline = startedAt + limit;
    let level = [];
    for (; ; ) {
      if (isSet()) {
        note("held");
        noteWait("answer after the click", limit, startedAt, false);
        return true;
      }
      const nodes = visibleOptionNodes2(doc, el);
      const labels = nodes.map((n) => optionLabel(n));
      if (labels.length && labels.some((l) => !was.has(l))) {
        const pick = citizenshipOption(drill, labels);
        if (pick) {
          await sleep(Math.max(TIMING.settleMs, 100));
          const fresh = visibleOptionNodes2(doc, el);
          const node = fresh.find((n) => optionLabel(n) === pick) || nodes[labels.indexOf(pick)];
          let target = node;
          for (const d of node.querySelectorAll("*")) {
            if (optionLabel(d) === pick) target = d;
          }
          try {
            target.scrollIntoView({ block: "nearest" });
          } catch (e) {
          }
          pressPointer(target);
          if (await settlesTo(row, shapes.concat([pick]))) return true;
          console.info(
            "[TailorCV] dropdown did not commit after choosing",
            JSON.stringify(pick),
            "in the level that opened:",
            labels.slice(0, 10)
          );
          return false;
        }
        if (labels.join("|") !== level.join("|")) note("level opened", labels.slice(0, 10).join(" | "));
        level = labels;
      }
      if (Date.now() >= deadline) break;
      await sleep(100);
    }
    noteWait("answer after the click", limit, startedAt, true);
    if (level.length) {
      console.info("[TailorCV] a level opened with no", JSON.stringify(drill), "row:", level.slice(0, 10));
      return false;
    }
    return null;
  }
  async function commitHierarchyPick(row, leaf, parents, fallback) {
    const deadline = Date.now() + TIMING.remoteSearchMs + Math.max(TIMING.commitWaitMs * 2, 1e3);
    const first = await pickInHierarchy(row, leaf, parents, deadline);
    if (first.ok) return true;
    if (!fallback || !first.sawRows || Date.now() >= deadline) return false;
    return (await pickInHierarchy(row, fallback, [], deadline)).ok;
  }
  async function pickInHierarchy(row, leaf, parents, deadline) {
    const el = row.el;
    const doc = el.ownerDocument || globalThis.document;
    const input = typableInput(row) || el;
    const listWaitMs = Math.max(TIMING.optionWaitMs * 2, 1e3);
    const text = (n) => optionLabel(n);
    const want = normalizeOptionText(leaf);
    const rowsNow = () => visibleOptionNodes2(doc, el);
    const leafRow = () => rowsNow().find((n) => normalizeOptionText(text(n)) === want) || null;
    const isSet = () => committed(row, leaf);
    const press2 = (node) => {
      let target = node;
      for (const d of node.querySelectorAll("*")) if (text(d) === text(node)) target = d;
      try {
        target.scrollIntoView({ block: "nearest" });
      } catch (e) {
      }
      pressPointer(target);
    };
    const takeLeaf = async () => {
      if (!leafRow()) return false;
      await sleep(Math.max(TIMING.settleMs, 100));
      const node = leafRow();
      if (!node) return false;
      press2(node);
      return settlesTo(row, [leaf]);
    };
    let sawRows = false;
    const waitRows = async (test) => {
      const until = Math.min(deadline, Date.now() + listWaitMs);
      for (; ; ) {
        const nodes = rowsNow();
        if (nodes.length) sawRows = true;
        if (nodes.length && test(nodes)) return nodes;
        if (Date.now() >= until) return nodes;
        await sleep(100);
      }
    };
    const isParent = (label, parent) => {
      const a = normalizeOptionText(label), b = normalizeOptionText(parent);
      return !!a && !!b && (a === b || a.includes(b) || b.includes(a));
    };
    const NAV_SEL = '[class*="chevron" i], [class*="caret-right" i], [class*="arrow-right" i], [aria-haspopup="true"], [aria-expanded]';
    const opensList = (node) => {
      try {
        return node.matches(NAV_SEL) || !!node.querySelector(NAV_SEL);
      } catch (e) {
        return false;
      }
    };
    const reopen = async () => {
      dismissListbox(el);
      await sleep(TIMING.settleMs);
      openWidget(row);
      return waitRows((nodes) => parents.some((p) => nodes.some((n) => isParent(text(n), p))));
    };
    let seen = [];
    try {
      scrollIntoView(el);
      dismissListbox(el);
      openWidget(row);
      await sleep(TIMING.settleMs);
      focus(input);
      writeValue(input, leaf);
      fire(input, "input");
      fireKey(input, "keydown", "Enter");
      fireKey(input, "keyup", "Enter");
      await waitForPromptResults(el, [leaf], isSet);
      if (rowsNow().length) sawRows = true;
      if (isSet()) return { ok: true, sawRows: true };
      if (await takeLeaf()) return { ok: true, sawRows: true };
      focus(input);
      writeValue(input, "");
      fire(input, "input");
      let top = await reopen();
      if (await takeLeaf()) return { ok: true, sawRows: true };
      for (const parent of parents) {
        if (Date.now() >= deadline) break;
        seen = top.map(text);
        const cat = top.find((n) => isParent(text(n), parent) && opensList(n));
        if (!cat) continue;
        const before = new Set(seen);
        press2(cat);
        await waitRows((nodes) => nodes.some((n) => !before.has(text(n))));
        if (isSet()) return { ok: true, sawRows: true };
        if (await takeLeaf()) return { ok: true, sawRows: true };
        top = await reopen();
      }
      console.info(
        "[TailorCV] no",
        JSON.stringify(leaf),
        "in this list \u2014 rows seen:",
        seen.slice(0, 15),
        "| first row:",
        (top[0] && top[0].outerHTML || "").slice(0, 300)
      );
      reportDropdownFailure(row, leaf, rowsNow());
      return { ok: false, sawRows };
    } catch (e) {
      return { ok: false, sawRows };
    } finally {
      dismissListbox(row.el);
    }
  }
  function pickReadFirst(readFirst, labels, wholeList) {
    if (readFirst.key === "saved") {
      const saved = pickSaved(readFirst.entry, labels);
      return saved != null && labels.includes(saved) ? saved : null;
    }
    const pick = coerce(readFirst.stored, {
      kind: "combobox",
      label: readFirst.label || "",
      options: labels,
      candidates: candidatesFor(readFirst.key, readFirst.stored, {}),
      candidateKey: readFirst.key,
      wholeList,
      sponsorship: readFirst.sponsorship,
      citizenHere: readFirst.citizenHere,
      country: readFirst.country
    });
    return pick != null && labels.includes(pick) ? pick : null;
  }
  function committed(row, value) {
    const after = reprobe(row);
    if (!after) return false;
    if (after.invalid && !picklistButton(row.el)) return false;
    if (!after.filled) return false;
    if (differentCountries(value, after.value)) return false;
    return commitMatches(value, after.value);
  }
  function differentCountries(value, shown) {
    const a = countryOf(value), b = countryOf(shown);
    return !!(a && b && a !== b);
  }
  async function settlesTo(row, shapes, ms) {
    const limit = ms == null ? TIMING.commitWaitMs : ms;
    const startedAt = Date.now();
    const deadline = startedAt + limit;
    for (; ; ) {
      if ((shapes || []).some((sh) => committed(row, sh))) {
        note("held");
        noteWait("field to hold it", limit, startedAt, false);
        return true;
      }
      if (Date.now() >= deadline) {
        noteWait("field to hold it", limit, startedAt, true);
        return false;
      }
      await sleep(Math.max(TIMING.settleMs, 100));
    }
  }
  function attachFile(input, file) {
    if (!input || !file) return false;
    try {
      const dt = new globalThis.DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      const set = !!(input.files && input.files.length > 0);
      fire(input, "input");
      fire(input, "change");
      return set;
    } catch (e) {
      return false;
    }
  }
  function dropFile(zone, file) {
    if (!zone || !file) return false;
    try {
      const dt = new globalThis.DataTransfer();
      dt.items.add(file);
      for (const type of ["dragenter", "dragover", "drop"]) {
        const ev = new globalThis.DragEvent(type, {
          bubbles: true,
          cancelable: true,
          dataTransfer: dt
        });
        zone.dispatchEvent(ev);
      }
      return true;
    } catch (e) {
      return false;
    }
  }
  function findDropZone(input) {
    if (!input) return null;
    let n = input.parentElement, depth = 0;
    while (n && depth < 5) {
      const cls = n.className && String(n.className) || "";
      if (/dropzone|drop-zone|filepond|uppy|drag/i.test(cls)) return n;
      const auto = n.getAttribute && n.getAttribute("data-automation-id") || "";
      if (/drop-?zone/i.test(auto)) return n;
      if (n.hasAttribute && (n.hasAttribute("data-uppy") || n.hasAttribute("data-filepond"))) return n;
      n = n.parentElement;
      depth++;
    }
    return null;
  }
  var B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var B64_LOOKUP = (() => {
    const table = new Uint8Array(256).fill(255);
    for (let i = 0; i < B64_ALPHABET.length; i++) table[B64_ALPHABET.charCodeAt(i)] = i;
    table["=".charCodeAt(0)] = 0;
    return table;
  })();
  function base64ToBytes(base64) {
    const src = String(base64 || "").replace(/[\s]/g, "");
    const clean3 = src.replace(/[^A-Za-z0-9+/=]/g, "");
    const padding = clean3.endsWith("==") ? 2 : clean3.endsWith("=") ? 1 : 0;
    const out = new Uint8Array(Math.floor(clean3.length / 4) * 3 - padding);
    let o = 0;
    for (let i = 0; i + 3 < clean3.length; i += 4) {
      const a = B64_LOOKUP[clean3.charCodeAt(i)];
      const b = B64_LOOKUP[clean3.charCodeAt(i + 1)];
      const c = B64_LOOKUP[clean3.charCodeAt(i + 2)];
      const dd = B64_LOOKUP[clean3.charCodeAt(i + 3)];
      const chunk = a << 18 | b << 12 | c << 6 | dd;
      if (o < out.length) out[o++] = chunk >> 16 & 255;
      if (o < out.length) out[o++] = chunk >> 8 & 255;
      if (o < out.length) out[o++] = chunk & 255;
    }
    return out;
  }
  function fileFromBase64(base64, filename, mime) {
    const bytes = base64ToBytes(base64);
    return new globalThis.File(
      [bytes],
      filename || "resume.pdf",
      { type: mime || "application/pdf" }
    );
  }
  async function setDateParts(row, iso) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    const want = { year: m[1], month: m[2], day: m[3] };
    let wrote = 0;
    for (const el of row.members || []) {
      const part = datePartOf(el);
      if (!part || !want[part]) continue;
      await typeText(el, want[part], 0);
      fire(el, "change");
      blur(el);
      wrote++;
    }
    return wrote > 0;
  }
  function accepts(decision, value, shown) {
    if (differentCountries(value, shown)) return false;
    if (decision && decision.row && decision.row.kind === "date-parts") return sameDate(value, shown);
    if (decision && decision.row && isCalendarInput(decision.row.el)) {
      const a = parseLooseDate(value), b = parseLooseDate(shown);
      if (a && b) return a.y === b.y && a.m === b.m && a.d === b.d;
    }
    if (commitMatches(value, shown)) return true;
    if (commitMatches(value, shown)) return true;
    for (const candidate of decision && decision.candidates || []) {
      if (commitMatches(candidate, shown)) return true;
    }
    if (decision && decision.readFirst && shown && pickReadFirst(decision.readFirst, [shown]) === shown) return true;
    if (decision && decision.readFirst && decision.readFirst.picked && commitMatches(decision.readFirst.picked, shown)) return true;
    return isPhoneField(decision && decision.row) && samePhone(value, shown);
  }
  function sameDate(iso, shown) {
    const want = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec(String(iso || "").trim());
    const got = String(shown || "").split("/").map((s) => s.trim());
    if (!want || !got.every((s) => /^\d+$/.test(s))) return false;
    const [, y, m, d] = want;
    const read = got.length === 3 ? { m: got[0], d: got[1], y: got[2] } : got.length === 2 ? { m: got[0], y: got[1] } : { y: got[0] };
    const same = (a, b) => a === void 0 || b === void 0 || Number(a) === Number(b);
    return same(y, read.y) && same(m, read.m) && same(d, read.d);
  }
  function isPhoneField(row) {
    return isPhoneNumberField(row);
  }
  function samePhone(wanted, shown) {
    const a = String(wanted || "").replace(/\D/g, "");
    const b = String(shown || "").replace(/\D/g, "");
    if (a.length < 6 || b.length < 6) return false;
    return a === b || a.endsWith(b) || b.endsWith(a);
  }
  async function setCalendarDate(row, value) {
    const date = parseLooseDate(value);
    const el = row.el;
    if (!date || !el) return false;
    const doc = el.ownerDocument || globalThis.document;
    const open = () => {
      const box = doc.getElementById("ui-datepicker-div");
      return box && isNodeDrawn(box) ? box : null;
    };
    const opened = async () => {
      const deadline = Date.now() + TIMING.optionWaitMs;
      for (; ; ) {
        if (open()) return true;
        if (Date.now() >= deadline) return false;
        await sleep(50);
      }
    };
    const choose = async (selector, wanted) => {
      const box = open();
      const list = box && box.querySelector(selector);
      if (!list || !Array.from(list.options).some((o) => o.value === String(wanted))) return false;
      if (list.value !== String(wanted)) {
        list.value = String(wanted);
        fire(list, "change");
        await sleep(Math.max(TIMING.settleMs, 50));
      }
      return true;
    };
    try {
      scrollIntoView(el);
      blur(el);
      focus(el);
      pressPointer(el);
      if (!open()) fire(el, "focus");
      if (!await opened()) {
        note("calendar did not open");
        return false;
      }
      note("opened");
      if (!await choose(".ui-datepicker-year", date.y) || !await choose(".ui-datepicker-month", date.m - 1)) {
        note("calendar does not offer", `${date.m}/${date.y}`);
        return false;
      }
      const box = open();
      const day = box && Array.from(box.querySelectorAll('td[data-handler="selectDay"] a')).find((a) => {
        const cell = a.closest("td");
        return (a.textContent || "").trim() === String(date.d) && cell.getAttribute("data-month") === String(date.m - 1) && cell.getAttribute("data-year") === String(date.y);
      });
      if (!day) {
        note("calendar does not offer", `day ${date.d}`);
        return false;
      }
      note("click", `day ${date.d}`);
      pressPointer(day);
      const deadline = Date.now() + TIMING.commitWaitMs;
      for (; ; ) {
        const shown = parseLooseDate(el.value);
        if (shown && shown.y === date.y && shown.m === date.m && shown.d === date.d) {
          note("held");
          return true;
        }
        if (Date.now() >= deadline) return false;
        await sleep(50);
      }
    } finally {
      if (open()) dismissListbox(el);
    }
  }
  async function applyDecision(decision) {
    const row = decision.row;
    const value = decision.value;
    if (!row || !row.el || !value) return { ok: false, outcome: "failed", shown: "" };
    const isList = row.kind === "combobox" || row.kind === "select" || isCalendarInput(row.el);
    if (isList) beginTimeline(row);
    if (decision.multiValues && decision.multiValues.length && row.multiPrompt) {
      const res = await commitPromptMulti(row, decision.multiValues);
      if (res.missing.length) decision.reason = `not in this employer's list: ${res.missing.join(", ")} \u2014 add any yourself`;
      const ok = res.pills.length > 0 && res.added.length + res.already.length > 0;
      endTimeline(ok ? "ok" : "empty");
      return { ok, outcome: ok ? "ok" : "empty", shown: res.pills.join(" | ") };
    }
    let wrote = false;
    switch (row.kind) {
      case "date-parts":
        wrote = await setDateParts(row, value);
        break;
      case "select":
        if (multiselectWidget(row.el)) {
          const picked = await commitMultiselect(
            row,
            value,
            decision.candidates,
            decision.readFirst,
            decision.source === "profile"
          );
          wrote = !!picked;
          if (picked) decision.candidates = (decision.candidates || []).concat(picked);
          break;
        }
        wrote = setSelect(row.el, value);
        if (!wrote && !hasRealOptions(row.el)) {
          wrote = await commitCombobox(
            row,
            value,
            decision.candidates,
            decision.readFirst,
            decision.drill,
            decision.place,
            decision.searchOnly
          );
        }
        break;
      case "combobox":
        wrote = decision.hierarchy && isWorkdayPrompt(row.el) ? await commitHierarchyPick(
          row,
          decision.hierarchy.leaf,
          decision.hierarchy.parents,
          decision.hierarchy.fallback
        ) : await commitCombobox(
          row,
          value,
          decision.candidates,
          decision.readFirst,
          decision.drill,
          decision.place,
          decision.searchOnly
        );
        break;
      case "radio":
      case "checkbox":
        wrote = setCheckable(row, value);
        break;
      case "choice":
        wrote = setChoice(row, value);
        break;
      case "contenteditable":
        wrote = setContentEditable(row.el, value);
        break;
      default:
        if (isCalendarInput(row.el)) {
          wrote = await setCalendarDate(row, value);
          if (wrote || row.el.readOnly) break;
        }
        wrote = setText(row.el, value);
        if (wrote && datePickerHost(row.el)) {
          fireKey(row.el, "keydown", "Enter");
          fireKey(row.el, "keyup", "Enter");
          fire(row.el, "change");
        }
        if (wrote) {
          await sleep(TIMING.settleMs);
          const check = reprobe(row);
          if (check && !check.filled) {
            await typeText(row.el, value, 8);
            blur(row.el);
          }
        }
        break;
    }
    const result = await verdict(decision, row, value, wrote);
    if (isList) endTimeline(result.outcome);
    if (!result.ok && (row.kind === "combobox" || row.kind === "select") && !(decision.options && decision.options.length)) {
      let labels = row.seenOptions && row.seenOptions.length ? row.seenOptions : [];
      const afterSearch = labels.length > 0 && !!(row.searchTrace && row.searchTrace.length);
      if (!labels.length) {
        const input = typableInput(row) || row.el;
        const after = reprobe(row);
        if (input && input.value && !(after && after.filled)) setText(input, "");
        else blur(row.el);
        await sleep(TIMING.settleMs);
        try {
          labels = await readComboboxOptions(row);
        } catch (e) {
          labels = [];
        }
      }
      if (labels.length) {
        decision.options = labels.map((label) => ({ value: label, label }));
        decision.optionsAfterSearch = afterSearch;
      }
    }
    return result;
  }
  function heldNow(decision) {
    const row = decision && decision.row;
    const after = row && reprobe(row);
    if (!after) return "gone";
    if (!after.filled) return "empty";
    if (after.value === decision.shown) return "ok";
    const loneCheckboxTicked = row.kind === "checkbox" && (row.options || []).length <= 1 && /^(yes|true|on|checked)$/i.test(String(decision.value));
    return loneCheckboxTicked || accepts(decision, decision.value, after.value) ? "ok" : "changed";
  }
  async function verdict(decision, row, value, wrote) {
    await sleep(TIMING.settleMs);
    const after = reprobe(row);
    if (!after) return { ok: wrote, outcome: wrote ? "ok" : "failed", shown: "" };
    if (after.invalid) return { ok: false, outcome: "rejected", shown: after.value };
    if (!after.filled) return { ok: false, outcome: "empty", shown: "" };
    const loneCheckboxTicked = row.kind === "checkbox" && (row.options || []).length <= 1 && /^(yes|true|on|checked)$/i.test(String(value));
    if (!loneCheckboxTicked && !accepts(decision, value, after.value)) {
      return { ok: false, outcome: "mismatch", shown: after.value };
    }
    return { ok: true, outcome: "ok", shown: after.value };
  }

  // src/autofill/tiles.js
  var probe3 = () => globalThis.__tcvFieldProbe;
  var norm2 = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  var MONTHS2 = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December"
  ];
  function tileText(tile) {
    const summary = tile.querySelector(".apply-flow-profile-item-tile__summary");
    return (summary && summary.getAttribute("aria-label") || tile.textContent || "").replace(/\s+/g, " ").trim();
  }
  function tileFlagged(tile) {
    return tile.classList.contains("apply-flow-profile-item-tile--invalid") || /fields to fix/i.test(tile.textContent || "");
  }
  function tileTitle(tile) {
    const t = tile.querySelector(".apply-flow-profile-item-tile__summary-title");
    const s = tile.querySelector(".apply-flow-profile-item-tile__summary-subtitle");
    return [t && t.textContent, s && s.textContent].map((x) => (x || "").replace(/\s+/g, " ").trim()).filter(Boolean).join(" \xB7 ");
  }
  function matchTileEntry(kind, text, entries) {
    const t = norm2(text);
    const years = new Set(String(text).match(/\b(19|20)\d{2}\b/g) || []);
    const scored = (entries || []).map((e, i) => {
      let score2 = 0;
      const name = norm2(kind === "education" ? e.school : e.company);
      if (name && t.includes(name)) score2 += 3;
      if (kind === "experience" && e.title && t.includes(norm2(e.title))) score2 += 3;
      const yearOf2 = (v) => (String(v || "").match(/\b(19|20)\d{2}\b/) || [])[0];
      if (yearOf2(e.to) && years.has(yearOf2(e.to))) score2 += 2;
      if (yearOf2(e.from) && years.has(yearOf2(e.from))) score2 += 1;
      return { e, i, score: score2 };
    }).sort((a, b) => b.score - a.score);
    if (!scored.length || scored[0].score < 2) return null;
    if (scored[1] && scored[1].score === scored[0].score) return null;
    return scored[0].e;
  }
  function monthShapes(mmYYYY) {
    const m = String(mmYYYY || "").match(/^(\d{1,2})\//);
    if (!m) return null;
    const n = Number(m[1]);
    if (n < 1 || n > 12) return null;
    const name = MONTHS2[n - 1];
    return [name, name.slice(0, 3), String(n).padStart(2, "0"), String(n)];
  }
  var yearOf = (v) => (String(v || "").match(/\b(19|20)\d{2}\b/) || [])[0] || "";
  function tileAnswer(kind, label, entry) {
    const l = String(label || "").toLowerCase();
    const isStart = /\b(start|from|begin)/.test(l);
    const isEnd = /\b(end|to|graduat|complet)/.test(l);
    if (/\bmonth\b/.test(l) && (isStart || isEnd)) {
      const shapes = monthShapes(isStart ? entry.from : entry.to);
      return shapes;
    }
    if (/\byear\b/.test(l) && (isStart || isEnd)) {
      const y = yearOf(isStart ? entry.from : entry.to);
      return y ? [y] : null;
    }
    if (kind === "education") {
      if (/\bc?gpa\b|overall result|grade point|\bgrade\b|percentage/.test(l)) return entry.gpa ? [entry.gpa] : null;
      if (/degree|qualification/.test(l)) return entry.degree ? candidatesFor("degree", entry.degree) : null;
      if (/area of study|major|field of study|discipline|speciali|subject/.test(l)) return entry.field ? [entry.field] : null;
      if (/school|university|college|institution|establishment/.test(l)) return entry.school ? [entry.school] : null;
      return null;
    }
    if (/description|responsibilit|duties|summary|achievement/.test(l)) return entry.description ? [entry.description] : null;
    if (/job title|\btitle\b|position|role|designation/.test(l)) return entry.title ? [entry.title] : null;
    if (/company|employer|organi[sz]ation/.test(l)) return entry.company ? [entry.company] : null;
    if (/current/.test(l)) return entry.current ? ["Yes"] : null;
    return null;
  }
  async function waitFor(fn, ms) {
    const deadline = Date.now() + ms;
    for (; ; ) {
      const v = fn();
      if (v) return v;
      if (Date.now() >= deadline) return null;
      await sleep(100);
    }
  }
  function openEditor(block) {
    const f = block.querySelector(".profile-item-content--form");
    return f && isNodeVisible(f) ? f : null;
  }
  function press(el) {
    const doc = el.ownerDocument || globalThis.document;
    const noSubmit = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    doc.addEventListener("submit", noSubmit, true);
    try {
      try {
        el.scrollIntoView({ block: "center" });
      } catch (e) {
      }
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
        try {
          el.dispatchEvent(new globalThis.MouseEvent(type, { bubbles: true, cancelable: true, view: globalThis.window || null }));
        } catch (e) {
        }
      }
      const click2 = new globalThis.MouseEvent("click", { bubbles: true, cancelable: true, view: globalThis.window || null });
      const cancelDefault = (e) => {
        if (e === click2) e.preventDefault();
      };
      doc.defaultView.addEventListener("click", cancelDefault);
      try {
        el.dispatchEvent(click2);
      } finally {
        doc.defaultView.removeEventListener("click", cancelDefault);
      }
    } finally {
      doc.removeEventListener("submit", noSubmit, true);
    }
  }
  function editorRows(editor) {
    const p = probe3();
    if (!p) return [];
    const els = p.fillableIn(editor).elements.filter(isVisible);
    return describeFields({ root: editor, fields: els });
  }
  async function fillEditor(kind, editor, entry) {
    const filled = [];
    for (const row of editorRows(editor)) {
      if (row.kind === "file") continue;
      if (row.filled && !row.invalid) continue;
      const shapes = tileAnswer(kind, row.label, entry);
      if (!shapes || !shapes.length) continue;
      let value = shapes[0];
      if (row.kind === "combobox" || row.kind === "select") {
        if (!(row.options || []).length) {
          const labels = await readComboboxOptions(row);
          if (labels.length) row.options = labels.map((l) => ({ value: l, label: l }));
        }
        const key = kind === "education" && /degree|qualification/i.test(row.label) ? "degree" : "";
        if ((row.options || []).length) {
          value = coerce(shapes[0], Object.assign({}, row, { candidates: shapes, candidateKey: key }));
          if (value == null) continue;
        } else if (key === "degree") {
          continue;
        }
      }
      const res = await applyDecision({ row, value, candidates: [value].concat(shapes), label: row.label });
      if (res.ok) filled.push(`${row.label.replace(/\s*\*$/, "")}: ${res.shown || value}`);
    }
    return filled;
  }
  function stillRejected(editor) {
    return editorRows(editor).filter((r) => r.invalid || r.required && !r.filled).map((r) => r.label);
  }
  async function fillProfileTiles(ctx, progress) {
    const facts = ctx && ctx.facts || {};
    const lists = {
      education: facts.educationEntries || [],
      experience: facts.workExperience || []
    };
    const out = [];
    for (const { block, kind } of profileTileBlocks()) {
      if (!kind) continue;
      const count = block.querySelectorAll(TILE_SEL).length;
      for (let i = 0; i < count; i++) {
        const tile = block.querySelectorAll(TILE_SEL)[i];
        if (!tile || !tileFlagged(tile)) continue;
        const shownAs = tileTitle(tile);
        const label = `${kind === "education" ? "Education" : "Experience"}: ${shownAs}`;
        const decision = {
          key: `tile:${kind}:${i}`,
          label,
          kind: "tile",
          row: { el: tile, kind: "tile" },
          action: ASK,
          value: "",
          source: "",
          reason: "",
          outcome: ""
        };
        out.push(decision);
        const entry = matchTileEntry(kind, tileText(tile), lists[kind]);
        if (!entry) {
          decision.reason = lists[kind].length ? `we could not tell which ${kind === "education" ? "school" : "job"} in your profile this is \u2014 open it and fix it` : `add your ${kind} to your profile, or fix this one here`;
          continue;
        }
        if (progress) progress("filling", { detail: label });
        const edit = tile.querySelector(".apply-flow-profile-item-tile__edit-item-icon");
        if (!edit) {
          decision.reason = "open this entry and fix it yourself";
          continue;
        }
        press(edit);
        const editor = await waitFor(() => openEditor(block), TIMING.tileOpenMs);
        if (!editor) {
          decision.reason = "the entry did not open \u2014 fix it yourself";
          continue;
        }
        await sleep(TIMING.settleMs + 150);
        const filled = await fillEditor(kind, editor, entry);
        const save = block.querySelector('.profile-item-footer .save-btn, [data-qa="profileItemInlineSaveButton"]');
        if (!save) {
          decision.reason = "fix this entry and save it yourself";
          continue;
        }
        press(save);
        const closed = await waitFor(() => !openEditor(block), TIMING.tileSaveMs);
        if (!closed) {
          const missing = stillRejected(editor);
          const cancel = block.querySelector(".profile-item-footer .cancel-btn");
          if (cancel) press(cancel);
          await waitFor(() => !openEditor(block), TIMING.tileSaveMs);
          decision.reason = missing.length ? `still needs: ${missing.join(", ")} \u2014 fix it yourself` : "it would not save \u2014 fix it yourself";
          continue;
        }
        await sleep(TIMING.settleMs + 150);
        const after = block.querySelectorAll(TILE_SEL)[i];
        if (after && tileFlagged(after)) {
          decision.reason = "saved, but the form still flags it \u2014 open it and check";
          continue;
        }
        decision.action = FILL;
        decision.source = "profile";
        decision.outcome = "ok";
        decision.value = filled.join(" \xB7 ") || "saved";
        decision.shown = decision.value;
      }
    }
    return out;
  }

  // src/autofill/successfactors.js
  var CLOSED_SECTION_SEL = 'button.rcmFormSectionTopBar[aria-expanded="false"]';
  var ROW_SEL = '[id$="_bgElementContainer"]';
  var FOLLOW_UP_START_RE = /^\s*if (yes|you (hold|have|are|were|answered))\b/i;
  function markFollowUps(rows) {
    let open = false;
    for (const row of inPageOrder(rows || [])) {
      if (row.required) {
        open = false;
        continue;
      }
      if (FOLLOW_UP_START_RE.test(String(row.label || ""))) open = true;
      if (open) row.afterFollowUp = true;
    }
  }
  function noteBlocks(rows, schools, jobs) {
    const first = (rows || []).find((r) => r.el);
    if (!first) return;
    const doc = first.el.ownerDocument;
    let notes = [];
    try {
      notes = Array.from(doc.querySelectorAll(".RCMFormField.instructionField"));
    } catch (e) {
      notes = [];
    }
    const headings = notes.map((n) => ({ n, text: (n.textContent || "").replace(/\s+/g, " ").trim() })).filter((h) => h.text && h.text.length <= 60 && !/^(note|please)\b/i.test(h.text));
    if (!headings.length) return;
    const ranked = (schools || []).map((s, i) => ({ s, i })).sort((a, b) => degreeRank(a.s.degree) - degreeRank(b.s.degree) || a.i - b.i).map((x) => x.s);
    for (const row of rows) {
      if (!row.el || inRepeatingRow(row)) continue;
      const at = placeOf(row);
      let heading = null;
      for (const h of headings) {
        if (h.n.compareDocumentPosition(at) & 4) heading = h;
        else break;
      }
      const block = heading ? blockFor(heading.text, ranked, jobs || []) : null;
      if (block) row.block = block;
    }
  }
  var ORDINAL_RE = /^(?:(2nd|second)|(3rd|third)|(4th|fourth))\b/i;
  function blockFor(text, schools, jobs) {
    const ord = ORDINAL_RE.exec(text);
    const n = !ord ? 0 : ord[1] ? 1 : ord[2] ? 2 : 3;
    if (/\b(education|qualification|academic)/i.test(text)) {
      if (!/\bhighest\b/i.test(text)) return null;
      return { kind: "education", entry: schools[n] || {}, heading: text };
    }
    if (/\b(experience|employment|employer)\b/i.test(text)) {
      if (/\b(current|present)\b/i.test(text)) {
        return { kind: "experience", entry: jobs.find((j) => j.current) || {}, heading: text };
      }
      if (/\b(previous|past|last|prior)\b/i.test(text)) {
        return { kind: "experience", entry: jobs.filter((j) => !j.current)[n] || {}, heading: text };
      }
    }
    return null;
  }
  function placeOf(row) {
    let n = row.el;
    for (let root = n && n.getRootNode && n.getRootNode(); root && root.nodeType === 11; root = n.getRootNode()) n = root.host;
    return n;
  }
  function inPageOrder(rows) {
    return rows.slice().sort((a, b) => {
      const x = placeOf(a), y = placeOf(b);
      if (!x || !y || x === y) return 0;
      return x.compareDocumentPosition(y) & 2 ? 1 : -1;
    });
  }
  function educationFromRows(rows) {
    const groups = /* @__PURE__ */ new Map();
    for (const row of rows || []) {
      if (!row.value || !inRepeatingRow(row) || !row.el.closest) continue;
      const box = row.el.closest(".rcmSectionComponent");
      if (!box) continue;
      if (!groups.has(box)) groups.set(box, {});
      const g = groups.get(box);
      const label = String(row.label || "").replace(/\*+\s*$/, "").trim();
      if (/^highest degree$/i.test(label)) g.highest = row.value;
      else if (/^degree$/i.test(label)) g.degree = row.value;
      else if (/^major\b/i.test(label)) g.major = row.value;
      else if (/^institution\/university country/i.test(label)) g.country = row.value;
      else if (/^institution\/university$/i.test(label)) g.institution = row.value;
    }
    const entries = Array.from(groups.values()).filter((g) => g.degree || g.major || g.institution);
    const highest = entries.filter((g) => /^yes\b/i.test(g.highest || ""));
    if (highest.length === 1) return highest[0];
    return entries.length === 1 ? entries[0] : null;
  }
  var UPLOAD_INPUT_WAIT_MS = 3e3;
  function attachmentBoxes(doc) {
    const d = doc || globalThis.document;
    let fields = [];
    try {
      fields = Array.from(d.querySelectorAll(".RCMFormField.attachmentField"));
    } catch (e) {
      fields = [];
    }
    const boxes = [];
    for (const field of fields) {
      const node = field.querySelector("label");
      const label = (node && node.textContent || "").replace(/\s+/g, " ").replace(/^\s*\*+\s*/, "").trim();
      const slot = documentSlotFor(label);
      if (slot) boxes.push({ field, slot, label, required: !!(node && node.querySelector(".requiredField")) });
    }
    return boxes;
  }
  function boxHasFile(field) {
    const link = field && field.querySelector('[id$="_attachDownloadLabel"]');
    return !!link && !link.classList.contains("displayNone");
  }
  async function openUploadInput(field, doc) {
    const d = doc || globalThis.document;
    const icon = field.querySelector('[id$="_attachIcon"]');
    if (!icon) return null;
    press(icon);
    const deadline = Date.now() + UPLOAD_INPUT_WAIT_MS;
    for (; ; ) {
      const inputs = Array.from(d.querySelectorAll('input.fileUpload[type="file"]')).filter((i) => isNodeVisible(i.closest(".attachmentUploadOptions") || i.parentElement));
      if (inputs.length) return inputs[inputs.length - 1];
      if (Date.now() >= deadline) return null;
      await sleep(100);
    }
  }
  async function waitForUpload(field, ms) {
    const deadline = Date.now() + ms;
    for (; ; ) {
      if (boxHasFile(field)) return true;
      if (Date.now() >= deadline) return false;
      await sleep(150);
    }
  }
  function expandSections(doc) {
    const d = doc || globalThis.document;
    let closed = [];
    try {
      closed = Array.from(d.querySelectorAll(CLOSED_SECTION_SEL));
    } catch (e) {
      closed = [];
    }
    for (const button of closed) press(button);
    return closed.length;
  }
  function inRepeatingRow(row) {
    for (let n = row && row.el, i = 0; n && i < 40; i++) {
      if (n.matches && n.matches(ROW_SEL)) return true;
      n = n.parentElement || (n.parentNode && n.parentNode.nodeType === 11 ? n.parentNode.host : null);
    }
    return false;
  }

  // src/autofill/repeaters.js
  var probe4 = () => globalThis.__tcvFieldProbe;
  var MAX_JOBS = 20;
  var MAX_SCHOOLS = 10;
  function headingText(group) {
    const id = group.getAttribute("aria-labelledby") || "";
    const doc = group.ownerDocument || globalThis.document;
    const h = id && doc.getElementById(id);
    return (h && h.textContent || "").replace(/\s+/g, " ").trim();
  }
  function sectionByHeading(re, doc) {
    const d = doc || globalThis.document;
    for (const g of d.querySelectorAll('[role="group"][aria-labelledby]')) {
      if (re.test(headingText(g))) return g;
    }
    return null;
  }
  function experienceSection(doc) {
    return sectionByHeading(/^(work )?experience$/i, doc);
  }
  function educationSection(doc) {
    return sectionByHeading(/^education$/i, doc);
  }
  function sectionPanels(section) {
    return Array.from(section.querySelectorAll('[role="group"][aria-labelledby]')).filter((g) => /\b\d+$/.test(headingText(g)) && g.parentElement && g.parentElement.closest('[role="group"][aria-labelledby]') === section);
  }
  function addButton(section) {
    return Array.from(section.querySelectorAll("button")).find((b) => /^add( another)?$/i.test((b.textContent || "").trim()) && b.closest('[role="group"][aria-labelledby]') === section) || null;
  }
  function inSection(section, row) {
    if (!section || !row) return false;
    const els = (row.members && row.members.length ? row.members : [row.el]).filter(Boolean);
    return els.some((el) => section.contains(outerHost(el)));
  }
  function outerHost(el) {
    let n = el;
    for (let root = n.getRootNode && n.getRootNode(); root && root.nodeType === 11; root = n.getRootNode()) n = root.host;
    return n;
  }
  function panelRows(panel) {
    const p = probe4();
    if (!p) return [];
    const els = p.fillableIn(panel).elements.filter(isVisible);
    return describeFields({ root: panel, fields: els }).map((r) => Object.assign(r, { scope: panel }));
  }
  function experienceAnswer(row, entry) {
    const label = String(row.label || "").replace(/\*\s*$/, "").trim();
    if (row.kind === "date-parts") {
      if (/\b(from|start|begin)/i.test(label)) return isoMonth(entry.from) || null;
      if (/\b(to|end)\b/i.test(label)) return entry.current ? null : isoMonth(entry.to) || null;
      return null;
    }
    if (row.kind === "checkbox") return /current/i.test(label) && entry.current ? "Yes" : null;
    if (/\blocation\b|\bcity\b/i.test(label)) return entry.location || null;
    const shapes = tileAnswer("experience", label, entry);
    return shapes && shapes.length ? shapes[0] : null;
  }
  function educationAnswer(row, entry) {
    const label = String(row.label || "").replace(/\*\s*$/, "").trim();
    if (row.kind === "date-parts") {
      if (/\b(from|start|begin)/i.test(label)) return isoYear(entry.from) ? [isoYear(entry.from)] : null;
      if (/\b(to|end|graduat|complet)/i.test(label)) return isoYear(entry.to) ? [isoYear(entry.to)] : null;
      return null;
    }
    if (row.kind === "checkbox") return null;
    const shapes = tileAnswer("education", label, entry);
    return shapes && shapes.length ? shapes : null;
  }
  var SECTIONS = {
    experience: {
      kind: "experience",
      find: experienceSection,
      max: MAX_JOBS,
      noun: "job",
      title: "Experience",
      shapes: (row, entry) => {
        const v = experienceAnswer(row, entry);
        return v ? [v] : null;
      },
      // Workday's resume read fills the company first; a block showing one is
      // matched to that job wherever it is in the list.
      identityRe: /company|employer|organi[sz]ation/i,
      identity: (e) => e.company,
      describe: (e) => [e.title, e.company].filter(Boolean).join(" \xB7 "),
      describeFull: (e) => [e.title, e.company, e.location, e.current ? `${e.from || ""} \u2013 present` : [e.from, e.to].filter(Boolean).join(" \u2013 ")].filter(Boolean).join(" \xB7 "),
      currentBox: true
    },
    education: {
      kind: "education",
      find: educationSection,
      max: MAX_SCHOOLS,
      noun: "school",
      title: "Education",
      shapes: educationAnswer,
      identityRe: /school|university|college|institution/i,
      identity: (e) => e.school,
      describe: (e) => [e.school, e.degree].filter(Boolean).join(" \xB7 "),
      describeFull: (e) => [e.school, e.degree, e.field, [e.from, e.to].filter(Boolean).join(" \u2013 ")].filter(Boolean).join(" \xB7 "),
      currentBox: false
    }
  };
  function sfSection(re, doc) {
    const d = doc || globalThis.document;
    for (const bar of d.querySelectorAll("button.rcmFormSectionTopBar")) {
      if (re.test((bar.textContent || "").replace(/\s+/g, " ").trim())) return bar.closest(".rcmFormSection");
    }
    return null;
  }
  function sfExperienceSection(doc) {
    return sfSection(/^((professional |work )?experience|previous employment|employment history)$/i, doc);
  }
  function sfEducationSection(doc) {
    return sfSection(/^(formal )?education$/i, doc);
  }
  function sfPanels(section) {
    const box = section.querySelector('[id$="_bgElementContainer"]');
    return box ? Array.from(box.children).filter((c) => c.querySelector(".rcmSectionComponent")) : [];
  }
  var sfAddButton = (section) => section.querySelector('[id$="_addRowBtn"]');
  function parseLocation(text) {
    const parts = String(text || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!parts.length || /^remote$/i.test(parts[0])) return {};
    const country = parts.length > 1 ? countryOf(parts[parts.length - 1]) : "";
    const rest = country ? parts.slice(0, -1) : parts;
    return { city: rest[0] || "", state: rest[1] || "", country: country || "" };
  }
  function sfRowAnswer(row, entry, kind) {
    const label = String(row.label || "").replace(/\*+\s*$/, "").trim();
    const date = (iso) => {
      const shaped = iso ? formatDateForField(iso, row.hints) : "";
      return shaped ? [shaped] : null;
    };
    const when = kind === "education" ? isoYear : isoMonth;
    if (/^(start|from) date$/i.test(label)) return date(when(entry.from));
    if (/^end date$/i.test(label)) return entry.current ? null : date(when(entry.to));
    if (/^year of passing$/i.test(label)) return date(isoYear(entry.to));
    if (/\bdate\b/i.test(label)) return null;
    if (/^if\b|\bhighest degree\b/i.test(label)) return null;
    if (kind === "experience") {
      if (/^present employer$/i.test(label)) return [entry.current ? "Yes" : "No"];
      const at = parseLocation(entry.location);
      if (/\bcountry\b/i.test(label)) return at.country ? countryShapes(at.country) : null;
      if (/^(state|province)\b/i.test(label)) return at.state ? [at.state] : null;
      if (/^city\b/i.test(label)) return at.city ? [at.city] : null;
    } else if (/\bcountry\b|^(state|province|city)\b/i.test(label)) {
      return null;
    }
    const shapes = tileAnswer(kind, label, entry);
    return shapes && shapes.length ? shapes : null;
  }
  var SF_SECTIONS = {
    experience: Object.assign({}, SECTIONS.experience, {
      find: sfExperienceSection,
      panels: sfPanels,
      add: sfAddButton,
      cascades: true,
      currentBox: false,
      identityRe: /^(company( name)?|current employer|employer)\b/i,
      shapes: (row, entry) => sfRowAnswer(row, entry, "experience")
    }),
    education: Object.assign({}, SECTIONS.education, {
      find: sfEducationSection,
      panels: sfPanels,
      add: sfAddButton,
      cascades: true,
      identityRe: /^(college\/university|institution\/university|school|university)\s*\*?$/i,
      shapes: (row, entry) => sfRowAnswer(row, entry, "education")
    })
  };
  async function fillPanel(panel, entry, spec, ask) {
    const filled = [];
    const byAi = [];
    let rows = panelRows(panel);
    const current2 = spec.currentBox && rows.find((r) => r.kind === "checkbox" && /current/i.test(r.label || ""));
    if (current2 && entry.current && !current2.filled) {
      const res = await applyDecision({ row: current2, value: "Yes", candidates: ["Yes"], label: current2.label });
      if (res.ok) filled.push("Currently work here");
      else log(spec, `"${current2.label}" did not take (${res.outcome})`);
      await sleep(TIMING.settleMs + 100);
      rows = panelRows(panel);
    }
    const tried = /* @__PURE__ */ new Set();
    for (let round2 = 0; round2 < (spec.cascades ? 3 : 1); round2++) {
      if (round2) {
        await sleep(TIMING.settleMs + 300);
        rows = panelRows(panel);
      }
      const todo = rows.filter((r) => !tried.has(r.key));
      if (!todo.length) break;
      for (const row of todo) {
        tried.add(row.key);
        if (row.kind === "checkbox" || row.kind === "file") continue;
        if (row.filled && !row.invalid) continue;
        const name = String(row.label || "").replace(/\s*\*$/, "");
        const shapes = spec.shapes(row, entry);
        let res = null;
        if (shapes && shapes.length) {
          const decision = { row, value: shapes[0], candidates: shapes, label: row.label };
          if (spec.kind === "education" && /degree|qualification/i.test(row.label || "")) {
            decision.readFirst = { key: "degree", stored: entry.degree };
          }
          res = await applyDecision(decision);
          if (res.ok) {
            filled.push(name);
            continue;
          }
          log(spec, `"${row.label}" did not take (${res.outcome})`);
        }
        const picked = await askModel(row, entry, spec, ask);
        if (picked) {
          filled.push(name);
          byAi.push(name);
        }
      }
    }
    filled.byAi = byAi;
    return filled;
  }
  var LIST_KINDS = /* @__PURE__ */ new Set(["combobox", "select", "radio", "choice"]);
  var PAGE_SIZED_LIST = 25;
  var NAMED_PLACE_RE = /\bcountry\b|^(state|province)\b/i;
  var FIELD_OF_STUDY_RE = /field of study|\bmajor\b|discipline|area of study|speciali[sz]ation|course of study|\bsubject\b/i;
  async function askModel(row, entry, spec, ask) {
    if (typeof ask !== "function" || !row.required || !LIST_KINDS.has(row.kind)) return false;
    if (classifySensitive(row.label)) return false;
    if (spec.kind === "education" && FIELD_OF_STUDY_RE.test(row.label || "") && !String(entry.field || "").trim()) return false;
    if (row.multiPrompt) return false;
    let options = (row.options || []).map((o) => typeof o === "string" ? o : o && o.label).filter(Boolean);
    const named = spec.cascades && NAMED_PLACE_RE.test(row.label || "");
    if (!named && !options.length && row.kind === "combobox") {
      try {
        options = await readComboboxOptions(row);
      } catch (e) {
        options = [];
      }
    }
    if (named) options = [];
    else if (!options.length || spec.cascades && options.length >= PAGE_SIZED_LIST) return false;
    let value = null;
    try {
      value = await ask(row, spec.describeFull(entry), options);
    } catch (e) {
      value = null;
    }
    if (!value) return false;
    const res = await applyDecision({ row, value, candidates: [value], label: row.label });
    if (!res.ok) log(spec, `"${row.label}": the model's "${value}" did not take (${res.outcome})`);
    return !!res.ok;
  }
  function stillMissing(panel, spec) {
    return panelRows(panel).filter((r) => r.required && (!r.filled || r.invalid && !spec.cascades)).map((r) => String(r.label || "").replace(/\s*\*$/, ""));
  }
  async function waitFor2(fn, ms) {
    const deadline = Date.now() + ms;
    for (; ; ) {
      const v = fn();
      if (v) return v;
      if (Date.now() >= deadline) return null;
      await sleep(100);
    }
  }
  function fillExperienceSection(ctx, progress, doc, ask, successFactors) {
    const jobs = ctx && ctx.facts && ctx.facts.workExperience || [];
    return fillSection((successFactors ? SF_SECTIONS : SECTIONS).experience, jobs, progress, doc, ask);
  }
  function fillEducationSection(ctx, progress, doc, ask, successFactors) {
    const facts = ctx && ctx.facts || {};
    const bankGpa = String((ctx && ctx.answerBank || {}).gpa || "").trim();
    const schools = (facts.educationEntries || []).map((s, i) => i === 0 && !s.gpa && bankGpa ? Object.assign({}, s, { gpa: bankGpa }) : s);
    return fillSection((successFactors ? SF_SECTIONS : SECTIONS).education, schools, progress, doc, ask);
  }
  async function fillSection(spec, allEntries, progress, doc, ask) {
    const section = spec.find(doc);
    const entries = (allEntries || []).slice(0, spec.max);
    if (!section || !entries.length) return [];
    const panelsOf = spec.panels || sectionPanels;
    const addOf = spec.add || addButton;
    const out = [];
    const decisionFor = (entry, n) => {
      const d = {
        key: `repeater:${spec.kind}:${n}`,
        kind: "tile",
        row: { el: section, kind: "tile" },
        label: `${spec.title}: ${spec.describe(entry) || `${spec.noun} ${n + 1}`}`,
        action: ASK,
        value: "",
        source: "",
        reason: "",
        outcome: ""
      };
      out.push(d);
      return d;
    };
    const finish = (d, panel, filled) => {
      const missing = stillMissing(panel, spec);
      if (missing.length) {
        d.reason = `still needs: ${missing.join(", ")} \u2014 fix it yourself`;
        return;
      }
      d.action = FILL;
      d.source = "profile";
      d.outcome = "ok";
      d.value = d.shown = filled.length ? filled.join(" \xB7 ") : "already filled";
      if (filled.byAi && filled.byAi.length) {
        d.source = "ai_forced";
        d.reason = `${filled.byAi.join(", ")} picked by AI from your resume \u2014 check ${filled.byAi.length === 1 ? "it" : "them"}`;
      }
    };
    const existing = panelsOf(section);
    log(spec, `${existing.length} block(s) on the page, ${entries.length} ${spec.noun}(s) in the profile`);
    const plan = assignEntries(existing.map(panelRows), entries, spec);
    const placed = /* @__PURE__ */ new Set();
    for (let b = 0; b < existing.length; b++) {
      const a = plan[b];
      if (a.job == null) {
        if (a.reason) log(spec, `block ${b + 1}: left alone \u2014 ${a.reason}`);
        continue;
      }
      placed.add(a.job);
      const entry = entries[a.job];
      const d = decisionFor(entry, a.job);
      log(spec, `block ${b + 1} \u2190 ${spec.noun} ${a.job + 1} (${spec.describe(entry)})${a.why ? " \u2014 " + a.why : ""}`);
      if (progress) progress("filling", { detail: d.label });
      finish(d, existing[b], await fillPanel(existing[b], entry, spec, ask));
    }
    const rest = entries.map((e, i) => i).filter((i) => !placed.has(i));
    for (let r = 0; r < rest.length; r++) {
      const i = rest[r];
      const d = decisionFor(entries[i], i);
      const add = addOf(section);
      if (!add) {
        d.reason = `could not find "Add Another" \u2014 add this ${spec.noun} yourself`;
        continue;
      }
      const before = panelsOf(section).length;
      press(add);
      const ok = await waitFor2(() => panelsOf(section).length > before, TIMING.tileOpenMs);
      if (!ok) {
        d.reason = `pressing "Add Another" did not add a block \u2014 add this ${spec.noun} yourself`;
        for (const j of rest.slice(r + 1)) decisionFor(entries[j], j).reason = `add this ${spec.noun} yourself`;
        log(spec, `"Add Another" did not add a block (still ${before}) \u2014 stopped`);
        break;
      }
      await sleep(TIMING.settleMs + 150);
      const panel = panelsOf(section)[before];
      log(spec, `added block ${before + 1} \u2190 ${spec.noun} ${i + 1} (${spec.describe(entries[i])})`);
      if (progress) progress("filling", { detail: d.label });
      finish(d, panel, await fillPanel(panel, entries[i], spec, ask));
    }
    return out;
  }
  function log(spec, msg) {
    const name = spec.kind === "education" ? "education" : "work experience";
    try {
      console.info(`[TailorCV] ${name}: ${msg}`);
    } catch (e) {
    }
  }
  var normText = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  function blockIdentity(rows, spec) {
    const r = rows.find((x) => x.kind !== "checkbox" && spec.identityRe.test(x.label || ""));
    return r && r.filled && r.value || "";
  }
  var sameName = (a, b) => {
    const x = normText(a), y = normText(b);
    return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
  };
  function assignEntries(blocks, entries, spec) {
    const taken = /* @__PURE__ */ new Set();
    const plan = blocks.map((rows) => {
      const name = blockIdentity(rows, spec);
      if (!name) return { job: null, positional: true };
      const i = entries.findIndex((e, k) => !taken.has(k) && sameName(name, spec.identity(e)));
      if (i < 0) return { job: null, reason: `it already holds "${name}", which is not in your profile` };
      taken.add(i);
      return { job: i, why: `already shows ${name}` };
    });
    let next = 0;
    for (const a of plan) {
      if (!a.positional) continue;
      while (next < entries.length && taken.has(next)) next++;
      if (next >= entries.length) {
        a.job = null;
        continue;
      }
      taken.add(next);
      a.job = next++;
    }
    return plan;
  }

  // src/autofill/run.js
  function storable(label, sensitive, employer) {
    const category = sensitive || classifySensitive(label, employer);
    return !category || STORABLE_SENSITIVE.has(category);
  }
  var MAX_REPAIR_SWEEPS = 1;
  var MAX_REVEAL_ROUNDS = 2;
  var MAX_PAGES = 4;
  var STATE_TTL_MS = 30 * 60 * 1e3;
  var MAX_DROPDOWNS_TO_OPEN = 25;
  var clock = startClock();
  var extensionReloaded = false;
  var stopRequested = false;
  function requestStop() {
    stopRequested = true;
  }
  function stoppedRun(decisions) {
    console.info("[TailorCV] autofill stopped by the person");
    return { error: "stopped", decisions, counts: summarize(decisions) };
  }
  function send(msg) {
    return new Promise((resolve2) => {
      try {
        globalThis.chrome.runtime.sendMessage(msg, (res) => resolve2(res || {}));
      } catch (e) {
        const error = String(e && e.message || e);
        if (/context invalidated/i.test(error)) extensionReloaded = true;
        resolve2({ error });
      }
    });
  }
  var state = {
    registry: {},
    // key -> value we wrote and verified
    userEdited: [],
    // keys the person typed in themselves
    answeredByUser: {},
    // key -> answer they gave in the sidebar
    imported: {},
    // application -> when the resume went into its profile import
    page: 1,
    startedAt: 0,
    origin: ""
  };
  function getState() {
    return state;
  }
  async function loadState() {
    const res = await send({ type: "AF_STATE_GET" });
    const saved = res && res.data;
    const origin = globalThis.location.origin;
    if (!saved || saved.origin !== origin) return false;
    if (!saved.startedAt || Date.now() - saved.startedAt > STATE_TTL_MS) return false;
    state = Object.assign(state, saved);
    return true;
  }
  async function saveState() {
    await send({ type: "AF_STATE_SET", data: {
      v: 1,
      origin: state.origin,
      page: state.page,
      startedAt: state.startedAt,
      registry: state.registry,
      userEdited: state.userEdited,
      answeredByUser: state.answeredByUser,
      imported: state.imported
    } });
  }
  async function clearState() {
    state = { registry: {}, userEdited: [], answeredByUser: {}, imported: {}, page: 1, startedAt: 0, origin: "" };
    await send({ type: "AF_STATE_CLEAR" });
  }
  async function resumeIfContinuing() {
    const form = isApplicationPage();
    if (!form) return 0;
    if (!await loadState()) return 0;
    if (state.page >= MAX_PAGES) return 0;
    state.page += 1;
    await saveState();
    return state.page;
  }
  async function nextPage() {
    if (!state.startedAt) {
      state.startedAt = Date.now();
      state.origin = globalThis.location.origin;
    }
    if (state.page < MAX_PAGES) state.page += 1;
    await saveState();
    return state.page;
  }
  var editWatcher = null;
  function watchUserEdits(form, onEdit) {
    stopWatchingUserEdits();
    if (!form || !form.root) return;
    const rows = /* @__PURE__ */ new Map();
    const before = /* @__PURE__ */ new Map();
    for (const row of describeFields(form)) {
      for (const el of row.members || []) rows.set(el, row);
      if (row.key) before.set(row.key, currentValue(row));
    }
    const handler = (event) => {
      const row = rows.get(event.target);
      if (!row || !row.key) return;
      const value = currentValue(row);
      if (!value || value === before.get(row.key)) return;
      if (!state.userEdited.includes(row.key)) state.userEdited.push(row.key);
      if (typeof onEdit === "function") {
        try {
          onEdit(row, event);
        } catch (e) {
        }
      }
    };
    editWatcher = { root: form.root, handler };
    for (const type of ["change", "blur"]) {
      form.root.addEventListener(type, handler, { capture: true, passive: true });
    }
  }
  function currentValue(row) {
    const now2 = reprobe(row);
    return now2 && now2.filled ? String(now2.value || "") : "";
  }
  function stopWatchingUserEdits() {
    if (!editWatcher) return;
    for (const type of ["change", "blur"]) {
      try {
        editWatcher.root.removeEventListener(type, editWatcher.handler, { capture: true });
      } catch (e) {
      }
    }
    editWatcher = null;
  }
  function learnableAnswers(decisions) {
    const out = [];
    for (const d of decisions || []) {
      if (!state.userEdited.includes(d.key)) continue;
      const after = reprobe(d.row);
      const value = after && after.value || "";
      if (!value || !after.filled) continue;
      if (!storable(d.label, d.sensitive, d.employer)) continue;
      if (isNeverFill(d.label) || looksSecret(value)) continue;
      if (d.row.kind === "file") continue;
      const type = d.row.hints && d.row.hints.type || "";
      if (type === "password") continue;
      const autocomplete = d.row.hints && d.row.hints.autocomplete || "";
      if (/^cc-|one-time-code/.test(autocomplete)) continue;
      if (!questionSignature(d.label)) continue;
      out.push({
        key: d.key,
        question: d.label,
        answer: value,
        options: optionLabels(d),
        profile_key: d.profileKey || ""
      });
    }
    return out;
  }
  var PAGE_MAX_ROWS = 150;
  function pageRecord(decisions, meta) {
    const cut = (s, n) => {
      const t = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
      return t.length <= n ? t : `${t.slice(0, n - 1)}\u2026`;
    };
    const rows = [];
    for (const d of decisions || []) {
      if (!d || d.action === SKIP) continue;
      const kind = d.kind || d.row && d.row.kind || "";
      if (kind === "password") continue;
      const value = d.shown || d.value || "";
      if (looksSecret(value)) continue;
      rows.push({
        label: cut(d.label || "(unlabelled field)", 160),
        value: cut(value, 200),
        action: d.action || "",
        source: d.source || "",
        reason: cut(d.reason || "", 160),
        byForm: !!d.byForm
      });
      if (rows.length >= PAGE_MAX_ROWS) break;
    }
    return {
      key: String(meta && meta.key || ""),
      title: cut(meta && meta.title || "", 80),
      rows
    };
  }
  function pageBlockers(decisions) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const d of decisions || []) {
      const row = d && d.row;
      if (row && row.kind === "tile") {
        if (d.action === ASK && row.el.isConnected && tileFlagged(row.el) && !seen.has(d.key)) {
          seen.add(d.key);
          out.push({ key: d.key, label: d.label, reason: d.reason || "fix this entry", decision: d });
        }
        continue;
      }
      if (!row || !row.required || seen.has(d.key)) continue;
      let reason = "";
      if (row.kind === "file") {
        if (!row.el || !row.el.isConnected) continue;
        if (!hasUploadedFile(row.el)) reason = "needs a file";
      } else {
        const now2 = reprobe(row);
        if (!now2) continue;
        if (!now2.filled) reason = "needs an answer";
        else if (now2.invalid) reason = "the form rejected this";
      }
      if (reason) {
        seen.add(d.key);
        out.push({ key: d.key, label: d.label || "(unlabelled field)", reason, decision: d });
      }
    }
    return out;
  }
  var MAX_FORCED = 20;
  function forceTargets(decisions) {
    const isEmpty = (d) => {
      const now2 = reprobe(d.row);
      return !!now2 && !now2.filled;
    };
    const knownAnswer = (d) => !!(d.value && d.source === "profile" && multiselectWidget(d.row.el));
    const blockers = pageBlockers(decisions).map((b) => b.decision);
    const failed = (decisions || []).filter((d) => d && d.row && d.outcome && d.outcome !== "ok" && !blockers.includes(d));
    return blockers.concat(failed).filter((d) => d.row && d.row.kind !== "file" && d.row.kind !== "tile" && !d.slot && !d.knownEmpty && !d.sensitive && !d.noServer && !classifySensitive(d.label, d.employer) && !isNeverFill(d.label) && isEmpty(d) && !knownAnswer(d)).slice(0, MAX_FORCED);
  }
  var MAX_SEARCH_STEPS = 4;
  function searchesTried(row) {
    return (row && row.searchTrace || []).filter((s) => s && s.typed).slice(0, MAX_SEARCH_STEPS).map((s) => {
      const found = (s.offered || s.firstOffered || []).filter(Boolean);
      return `"${String(s.typed).slice(0, 80)}" \u2192 ${found.length ? found.join(" | ") : "nothing"}`.slice(0, 600);
    });
  }
  async function forceAnswers(ctx, decisions, onProgress) {
    const progress = typeof onProgress === "function" ? onProgress : () => {
    };
    const targets = forceTargets(decisions);
    if (!targets.length) return { forced: 0 };
    for (const d of targets) {
      if (d.kind === "combobox" && !(d.options && d.options.length)) {
        const labels = await readComboboxOptions(d.row);
        if (labels.length) {
          d.row.options = labels.map((l) => ({ value: l, label: l }));
          d.options = d.row.options;
          d.optionsAfterSearch = typedInto(d.row);
        }
      }
    }
    const searchBoxes = /* @__PURE__ */ new Set();
    const fields = targets.map((d) => {
      const options = d.optionsAfterSearch ? [] : (d.options || []).map((o) => typeof o === "string" ? o : o.label).filter(Boolean).slice(0, 300);
      const searched = d.kind === "combobox" && !options.length ? searchesTried(d.row) : [];
      if (searched.length) searchBoxes.add(d);
      return {
        i: decisions.indexOf(d),
        label: d.block ? `${d.label} (${d.block})` : d.label,
        kind: d.kind,
        required: !!d.row.required,
        sensitive: false,
        recallOnly: false,
        compose: false,
        documentSlot: null,
        options,
        // A list that shows nothing until typed into: what the searches found.
        searched
      };
    });
    const res = await send({
      type: "AF_PLAN",
      payload: {
        url: globalThis.location.href,
        host: globalThis.location.hostname,
        ats: (findForm() || {}).ats || "generic",
        jobTitle: ctx && ctx.jobTitle || "",
        jobCompany: ctx && ctx.jobCompany || "",
        jdExcerpt: String(ctx && ctx.jdExcerpt || "").slice(0, 2e3),
        force: true,
        fields
      }
    });
    if (res.error) {
      console.info(`[TailorCV] resume pass: sent ${targets.length} (${targets.map((d) => d.label).join(", ")}) \u2014 request failed: ${res.error}`);
      return { error: res.error };
    }
    const answers = res.data && res.data.answers || {};
    const answered = [];
    const rawOf = /* @__PURE__ */ new Map();
    for (const d of targets) {
      const a = answers[String(decisions.indexOf(d))];
      if (!a || !String(a.value || "").trim()) continue;
      rawOf.set(d, String(a.value));
      const typed = d.kind === "text" || d.kind === "textarea";
      const value = typed ? coerce(String(a.value), d.row) : String(a.value);
      if (value === null) continue;
      if (searchBoxes.has(d)) {
        const own = d.source !== "ai_forced" && d.value ? [String(d.value)].concat((d.candidates || []).map(String)) : [];
        d.searchOnly = { own: own.filter((s) => s.trim()) };
      }
      d.value = value;
      d.action = FILL;
      d.source = "ai_forced";
      d.confidence = Number(a.confidence) || 0.6;
      d.candidates = [];
      if (d.readFirst) d.readFirst = { key: "", stored: value };
      d.reason = ctx && ctx.resumePass ? "best answer from your resume \u2014 check it" : "best answer from your resume, so auto-apply could continue \u2014 check it";
      answered.push(d);
    }
    if (answered.length) {
      stopWatchingUserEdits();
      try {
        await writeAll(answered, ctx, progress, true);
      } finally {
        watchUserEdits(findForm(), null);
      }
      handBackFailed(answered);
    }
    logResumePass(fields, targets, rawOf, answered);
    return { forced: answered.filter((d) => d.action === FILL).length };
  }
  function logResumePass(fields, targets, rawOf, answered) {
    try {
      const short = (s, n) => {
        const t = String(s == null ? "" : s);
        return t.length > n ? `${t.slice(0, n - 1)}\u2026` : t;
      };
      const sent = targets.map((d, k) => {
        const f = fields[k] || {};
        const seen = f.options && f.options.length ? `options: ${short(f.options.join(" | "), 80)}` : f.searched && f.searched.length ? `search box: ${short(f.searched.join(" ; "), 80)}` : "typed";
        return `  ${f.required ? "required" : "optional"}  ${short(d.label, 60)}  [${seen}]`;
      });
      const got = answered.map((d) => {
        const raw = rawOf.get(d);
        const shaped = String(d.value) !== raw ? ` \u2192 written as "${short(d.value, 40)}"` : "";
        return `  "${short(raw, 40)}"${shaped} \u2192 ${d.outcome || "not written"}  ${short(d.label, 60)}`;
      });
      const none = targets.filter((d) => !answered.includes(d)).map((d) => {
        const raw = rawOf.get(d);
        return `  ${short(d.label, 60)}${raw ? `  (answered "${short(raw, 40)}", which does not fit this field)` : ""}`;
      });
      console.info([
        `[TailorCV] resume pass: sent ${targets.length}, answered ${answered.length}`,
        "sent:",
        ...sent,
        ...got.length ? ["answered:", ...got] : [],
        ...none.length ? ["no answer:", ...none] : []
      ].join("\n"));
    } catch (e) {
    }
  }
  function askBlockField(ctx) {
    return async (row, entryText, options) => {
      const label = String(row.label || "").replace(/\s*\*+\s*$/, "");
      const res = await send({
        type: "AF_PLAN",
        payload: {
          url: globalThis.location.href,
          host: globalThis.location.hostname,
          ats: (findForm() || {}).ats || "generic",
          jobTitle: ctx && ctx.jobTitle || "",
          jobCompany: ctx && ctx.jobCompany || "",
          jdExcerpt: "",
          force: true,
          fields: [{
            i: 0,
            label: entryText ? `${label} \u2014 for: ${entryText}` : label,
            kind: row.kind,
            required: true,
            sensitive: false,
            recallOnly: false,
            compose: false,
            documentSlot: null,
            options: options.slice(0, 300)
          }]
        }
      });
      const a = !res.error && res.data && res.data.answers && res.data.answers["0"];
      const value = a && String(a.value || "").trim();
      return value && (!options.length || options.includes(value)) ? value : null;
    };
  }
  async function runAutofill(ctx, onProgress) {
    const progress = (phase, extra) => {
      if (typeof onProgress === "function") {
        try {
          onProgress(Object.assign({ phase }, extra || {}));
        } catch (e) {
        }
      }
    };
    clock = startClock();
    clearTimelines();
    extensionReloaded = false;
    stopRequested = false;
    ctx = Object.assign({}, ctx, {
      jobCountry: await jobCountry(globalThis.location.href),
      jobCompany: visaEmployer(globalThis.location.href, ctx && ctx.jobCompany)
    });
    if (detectAts(globalThis.location.href) === "successfactors" && expandSections()) {
      progress("scanning", { detail: "opening the form\u2019s sections" });
      clock.quiet(await waitForQuiet(globalThis.document.body));
    }
    let form = findForm();
    if (!form) {
      const page = isApplicationPage();
      if (page && page.tilesOnly) form = page;
    }
    if (!form) return { error: "no_form", decisions: [], counts: summarize([]) };
    const hasTiles = profileTileBlocks().some((b) => b.kind);
    if (!state.startedAt) {
      state.startedAt = Date.now();
      state.origin = globalThis.location.origin;
    }
    attachedThisRun.clear();
    resumeUsed = { kind: "", fallback: "" };
    const isSf = form.ats === "successfactors" || detectAts(globalThis.location.href) === "successfactors";
    const sfDocuments = isSf ? await clock.time("documents", () => attachSfDocuments(ctx, progress)) : [];
    if (sfDocuments.length) clock.quiet(await waitForQuiet(globalThis.document.body));
    progress("scanning");
    let rows = await clock.time("scan", () => describeFields(form));
    if (isSf) rows = rows.filter((r) => !(r.el && r.el.classList && r.el.classList.contains("fileUpload")));
    if (!rows.length && !hasTiles) return { error: "no_fields", decisions: [], counts: summarize([]) };
    let decisions = [];
    const fileRows = rows.filter((r) => r.kind === "file");
    const docsStart = clock.now();
    if (fileRows.length) {
      const filledBefore = new Set(rows.filter((r) => r.filled).map((r) => r.key));
      decisions = decide(fileRows, ctx, null, state);
      const app = applicationKey();
      const step = Number((globalThis.location.pathname.match(/\/section\/(\d+)/) || [])[1] || 1);
      for (const d of decisions) {
        if (d.action === DOCUMENT && isProfileImport(d.row) && (state.imported && state.imported[app] || step > 1)) {
          d.action = SKIP;
          d.reason = "your resume was already imported on an earlier page of this application";
        }
      }
      await writeAll(decisions, ctx, progress);
      if (decisions.some((d) => d.action === DOCUMENT && d.outcome === "ok" && isProfileImport(d.row))) {
        state.imported = Object.assign({}, state.imported, { [app]: Date.now() });
      }
      if (decisions.some((d) => d.action === DOCUMENT && d.outcome === "ok")) {
        if (decisions.some((d) => d.formRead)) {
          progress("scanning", { detail: "letting the form read your resume" });
          clock.quiet(await waitForQuiet(form.root));
        }
        rows = describeFields(findForm() || form);
        for (const r of rows) {
          if (r.kind !== "file" && r.filled && !r.invalid && !filledBefore.has(r.key)) r.filledByForm = true;
        }
      }
      clock.add("documents", clock.now() - docsStart);
    }
    decisions = sfDocuments.concat(decisions);
    if (stopRequested) return stoppedRun(decisions);
    const jobs = ctx && ctx.facts && ctx.facts.workExperience || [];
    const expSection = jobs.length ? isSf ? sfExperienceSection() : experienceSection() : null;
    const schools = ctx && ctx.facts && ctx.facts.educationEntries || [];
    const eduSection = schools.length ? isSf ? sfEducationSection() : educationSection() : null;
    const inRepeater = (r) => inSection(expSection, r) || inSection(eduSection, r) || inRepeatingRow(r);
    if (isSf) {
      markFollowUps(rows.filter((r) => !inRepeatingRow(r)));
      noteBlocks(rows, schools, jobs);
      ctx = Object.assign({}, ctx, { sfEducation: educationFromRows(rows) });
    }
    const fieldRows = rows.filter((r) => r.kind !== "file" && !inRepeater(r));
    decisions = decisions.concat(await fillInTwoWaves(await planFor(fieldRows, ctx, progress), ctx, progress));
    if (stopRequested) return stoppedRun(decisions);
    const sfRows = rows.filter((r) => r.kind !== "file" && inRepeatingRow(r) && !inSection(expSection, r) && !inSection(eduSection, r));
    if (sfRows.length) {
      decisions = decisions.concat(decide(sfRows, ctx, null, state).map((d) => {
        d.noServer = true;
        if (d.row.filled) {
          d.action = SKIP;
          d.value = d.row.value;
          d.reason = "as SuccessFactors filled it from your profile";
        } else {
          d.action = d.row.required ? ASK : SKIP;
          d.value = "";
          d.reason = "a SuccessFactors row \u2014 fill it in on the page";
        }
        return d;
      }));
    }
    if (stopRequested) return stoppedRun(decisions);
    if (expSection) {
      await clock.time("experience", async () => {
        clock.quiet(await waitForQuiet(form.root));
        decisions = decisions.concat(await fillExperienceSection(ctx, progress, void 0, askBlockField(ctx), isSf));
      });
    }
    if (eduSection) {
      await clock.time("education", async () => {
        clock.quiet(await waitForQuiet(form.root));
        decisions = decisions.concat(await fillEducationSection(ctx, progress, void 0, askBlockField(ctx), isSf));
      });
    }
    for (const d of decisions) {
      if (d.row && d.row.filledByForm && d.action === SKIP) {
        d.byForm = true;
        d.reason = "filled by the form from your resume \u2014 check it";
      }
    }
    if (stopRequested) return stoppedRun(decisions);
    await redecideFailedSaved(decisions, ctx, progress);
    const repairStart = clock.now();
    await repairSweeps(decisions, ctx, progress);
    clock.add("repair", clock.now() - repairStart);
    const revealStart = clock.now();
    let revealed = 0;
    while (revealed < MAX_REVEAL_ROUNDS) {
      if (stopRequested) return stoppedRun(decisions);
      const before = new Set(rows.map((r) => r.key));
      clock.quiet(await waitForQuiet(form.root));
      const fresh = describeFields(findForm() || form);
      if (ctx && ctx.sfEducation !== void 0) {
        markFollowUps(fresh.filter((r) => !inRepeatingRow(r)));
        noteBlocks(fresh, ctx.facts && ctx.facts.educationEntries || [], ctx.facts && ctx.facts.workExperience || []);
      }
      const added = fresh.filter((r) => r.key && !before.has(r.key) && !(r.kind === "file" && isProfileImport(r)) && !inRepeater(r));
      if (!added.length) break;
      revealed++;
      progress("scanning", { detail: `${added.length} new field(s) appeared` });
      const extra = await fillInTwoWaves(await planFor(added, ctx, progress), ctx, progress);
      if (stopRequested) return stoppedRun(decisions.concat(extra));
      await redecideFailedSaved(extra, ctx, progress);
      await repairSweeps(extra, ctx, progress);
      decisions = decisions.concat(extra);
      rows = fresh;
    }
    clock.add("reveal", clock.now() - revealStart);
    if (stopRequested) return stoppedRun(decisions);
    if (hasTiles) {
      const tiled = await clock.time("tiles", () => fillProfileTiles(ctx, progress));
      decisions = decisions.concat(tiled);
    }
    if (stopRequested) return stoppedRun(decisions);
    await clock.time("refill", () => refillCleared(decisions, progress, form.root));
    handBackFailed(decisions);
    await clock.time("reread_options", () => rereadEmptyLists(decisions));
    if (stopRequested) return stoppedRun(decisions);
    if (ctx && ctx.resumePass && forceTargets(decisions).length) {
      progress("resume", {});
      const forced = await clock.time("resume_pass", () => forceAnswers(ctx, decisions, progress));
      if (forced && forced.error) console.warn("[TailorCV] resume pass failed \u2014", forced.error);
    }
    await saveState();
    watchUserEdits(form, null);
    const timing = clock.summary();
    console.info(`[TailorCV] autofill took ${timing.totalMs} ms`);
    console.table(timing.phases);
    if (timing.slowFields.length) console.table(timing.slowFields);
    if (timing.quietWaits.length) console.table(timing.quietWaits);
    printTimelines();
    return {
      timing,
      decisions,
      counts: summarize(decisions),
      serverError: decisions.serverError || "",
      extensionReloaded,
      page: state.page,
      opaqueHosts: form.opaqueHosts || 0,
      ats: form.ats,
      // Which resume went up on this page: 'tailored', 'base', or '' (none did).
      resumeUsed: resumeUsed.kind,
      resumeFallback: resumeUsed.fallback
    };
  }
  var JOB_COUNTRY_WAIT_MS = 3e3;
  async function jobCountry(url) {
    if (detectAts(url) !== "workday") return "";
    let timer = null;
    const res = await Promise.race([
      send({ type: "JOB_COUNTRY", url }),
      new Promise((resolve2) => {
        timer = setTimeout(() => resolve2({}), JOB_COUNTRY_WAIT_MS);
      })
    ]);
    clearTimeout(timer);
    const posted = res && res.data;
    return posted && typeof posted.country === "string" ? countryOf(posted.country) : jobCountryFromUrl(url);
  }
  async function repairSweeps(decisions, ctx, progress) {
    for (let sweep = 0; sweep < MAX_REPAIR_SWEEPS; sweep++) {
      let broken = decisions.filter((d) => d.outcome && d.outcome !== "ok" && d.value && !d.redecided);
      if (!broken.length) break;
      await sleep(TIMING.settleMs);
      for (const d of broken) {
        const shapes = [d.value].concat(d.candidates || []);
        if (d.row && d.row.kind !== "file" && await settlesTo(d.row, shapes, 0)) {
          const now2 = reprobe(d.row);
          d.outcome = "ok";
          d.shown = now2 && now2.value || d.value;
          if (d.key) state.registry[d.key] = d.value;
        }
      }
      broken = broken.filter((d) => d.outcome !== "ok");
      if (!broken.length) break;
      for (const d of broken) {
        if (d.row && isPhoneRow(d.row)) {
          const alt = alternatePhone(d.value, ctx);
          if (d.row.hasCountryWidget && String(alt).startsWith("+")) continue;
          if (d.row.hints && d.row.hints.type === "number" && String(alt).startsWith("+")) continue;
          if (alt && alt !== d.value) d.value = alt;
          continue;
        }
        const next = nextCandidate(d);
        if (next) {
          d.candidates = d.candidates.filter((c) => c !== d.value);
          d.value = next;
        }
      }
      progress("repairing", { total: broken.length });
      await writeAll(broken, ctx, progress, true);
    }
  }
  function handBackFailed(decisions) {
    for (const d of decisions) {
      if ((d.action === FILL || d.action === SUGGEST) && d.outcome && d.outcome !== "ok") {
        d.action = ASK;
        d.reason = outcomeReason(d);
      }
    }
  }
  function isPhoneRow(row) {
    return isPhoneNumberField(row);
  }
  function applicationKey() {
    const loc = globalThis.location;
    return `${loc.origin}${loc.pathname.replace(/\/section\/\d+\/?$/, "").replace(/\/+$/, "")}`;
  }
  function isProfileImport(row) {
    if (!row) return false;
    if (/\bimport\b|\bpars(e|er|ing)\b/i.test(row.label || "")) return true;
    const cls = row.el && row.el.className || "";
    return /profile-import/i.test(String(cls));
  }
  var REFILL_ROUNDS = 2;
  async function refillCleared(decisions, progress, root) {
    const emptied = () => decisions.filter((d) => {
      if (!(d.action === FILL || d.action === SUGGEST) || d.outcome !== "ok") return false;
      if (!d.row || d.row.kind === "file" || d.row.kind === "tile") return false;
      if (d.key && state.userEdited.includes(d.key)) return false;
      const held = heldNow(d);
      return held === "empty" || held === "changed";
    });
    for (let round2 = 0; round2 < REFILL_ROUNDS; round2++) {
      const lost = emptied();
      if (!lost.length) return;
      console.info(
        `[TailorCV] the form emptied or changed ${lost.length} answer(s) after they were filled \u2014 filling again:`,
        lost.map((d) => d.label).join(" | ")
      );
      progress("repairing", { total: lost.length, detail: "the form cleared some answers \u2014 filling them again" });
      for (const d of lost) {
        const result = await applyDecision(d);
        d.outcome = result.outcome;
        d.shown = result.shown;
        if (!result.ok) {
          d.action = ASK;
          d.reason = "the form cleared this after we filled it";
        }
        clock.quiet(await waitForQuiet(root));
      }
    }
    for (const d of emptied()) {
      d.action = ASK;
      d.outcome = "cleared";
      d.reason = "the form cleared this after it was filled \u2014 choose it again";
    }
  }
  var OWN_UI = "#tailorcv-sidebar, #tailorcv-launcher";
  function isOwnUi(node) {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    try {
      return !!(el && el.closest && el.closest(OWN_UI));
    } catch (e) {
      return false;
    }
  }
  function waitForQuiet(root) {
    const doc = root && root.ownerDocument || globalThis.document;
    const target = doc && doc.body || root;
    return new Promise((resolve2) => {
      const start = Date.now();
      let last = start;
      let obs = null;
      try {
        obs = new globalThis.MutationObserver((records) => {
          if (records.some((r) => !isOwnUi(r.target))) last = Date.now();
        });
        obs.observe(target, { childList: true, subtree: true, attributes: true });
      } catch (e) {
        obs = null;
      }
      const tick = () => {
        const now2 = Date.now();
        const waited = now2 - start;
        const quiet = now2 - last;
        const capped = waited >= TIMING.revealMaxMs;
        if (capped || waited >= TIMING.revealWatchMs && (quiet >= TIMING.revealQuietMs || last === start)) {
          try {
            if (obs) obs.disconnect();
          } catch (e) {
          }
          resolve2({ ms: waited, capped });
          return;
        }
        setTimeout(tick, 100);
      };
      setTimeout(tick, Math.min(100, TIMING.revealWatchMs));
    });
  }
  function nextCandidate(d) {
    if (!d || !d.candidates || d.candidates.length < 2) return "";
    const current2 = String(d.value || "").toLowerCase();
    const next = d.candidates.find((c) => String(c).toLowerCase() !== current2);
    return next || "";
  }
  function alternatePhone(value, ctx) {
    const stored = String(ctx && ctx.answerBank && ctx.answerBank.phone || value || "");
    const parts = splitPhone(stored);
    if (!parts.dialCode) return "";
    return String(value).startsWith("+") ? parts.national : parts.e164;
  }
  function decisionsToWrite(decisions) {
    return decisions.filter((d) => d.action === FILL || d.action === SUGGEST || d.action === DOCUMENT);
  }
  var MAX_REREADS = 8;
  async function rereadEmptyLists(decisions) {
    const empty = decisions.filter((d) => (d.action === ASK || d.action === PROFILE) && d.kind === "combobox" && d.row && d.row.el && d.row.el.isConnected && !inRepeatingRow(d.row) && !(d.options && d.options.length)).slice(0, MAX_REREADS);
    for (const d of empty) {
      const now2 = reprobe(d.row);
      if (now2 && now2.filled) continue;
      const labels = await readComboboxOptions(d.row);
      if (labels.length) {
        d.row.options = labels.map((l) => ({ value: l, label: l }));
        d.options = d.row.options;
        d.optionsAfterSearch = typedInto(d.row);
      }
    }
  }
  function typedInto(row) {
    return !!(row && row.searchTrace && row.searchTrace.length);
  }
  async function planFor(rows, ctx, progress) {
    let decisions = decide(rows, ctx, null, state);
    const needOptions = decisions.filter((d) => (d.action === ASK || d.action === PROFILE) && (d.kind === "combobox" || d.kind === "select" && !d.options.length) && !d.row.filled).slice(0, MAX_DROPDOWNS_TO_OPEN);
    if (needOptions.length) {
      progress("reading", { total: needOptions.length });
      await clock.time("read_options", async () => {
        for (const d of needOptions) {
          const labels = await readComboboxOptions(d.row);
          if (labels.length) {
            d.row.options = labels.map((l) => ({ value: l, label: l }));
            d.options = d.row.options;
          }
        }
      });
      decisions = decide(rows, ctx, null, state);
    }
    const toAsk = fieldsForServer(decisions);
    if (!toAsk.length) return { decisions, server: null };
    return { decisions, server: askServer(rows, ctx, decisions, toAsk) };
  }
  async function askServer(rows, ctx, decisions, toAsk) {
    const res = await send({
      type: "AF_PLAN",
      payload: {
        url: globalThis.location.href,
        host: globalThis.location.hostname,
        ats: (findForm() || {}).ats || "generic",
        jobTitle: ctx && ctx.jobTitle || "",
        jobCompany: ctx && ctx.jobCompany || "",
        jdExcerpt: String(ctx && ctx.jdExcerpt || "").slice(0, 2e3),
        fields: toAsk
      }
    });
    if (res.error) {
      decisions.forEach((d) => {
        if (d.action === ASK && !d.reason) d.reason = res.error;
      });
      decisions.serverError = res.error;
      decisions.quotaExhausted = res.code === "upgrade_required";
      return decisions;
    }
    return decide(rows, ctx, res.data || {}, state);
  }
  async function fillInTwoWaves(plan, ctx, progress) {
    const local = plan.decisions;
    progress("filling", { done: 0, total: decisionsToWrite(local).length });
    await clock.time("local_writes", () => writeAll(local, ctx, progress));
    if (!plan.server) return local;
    progress("thinking");
    const answered = await clock.time("server_wait", () => plan.server);
    if (stopRequested) return local;
    const wroteLocally = new Set(decisionsToWrite(local));
    const merged = answered.map((d, i) => wroteLocally.has(local[i]) ? local[i] : d);
    merged.serverError = answered.serverError;
    merged.quotaExhausted = answered.quotaExhausted;
    const wave2 = merged.filter((d, i) => d !== local[i] && decisionsToWrite([d]).length);
    for (const d of wave2) {
      const now2 = reprobe(d.row);
      if (now2 && now2.filled && !d.row.filled) {
        d.action = SKIP;
        d.reason = "you filled this while we were writing";
        if (d.key && !state.userEdited.includes(d.key)) state.userEdited.push(d.key);
      }
    }
    await clock.time("server_writes", () => writeAll(wave2, ctx, progress));
    return merged;
  }
  async function writeAll(decisions, ctx, progress, isRepair) {
    const todo = isRepair ? decisions : decisionsToWrite(decisions);
    let done2 = 0;
    for (const d of todo) {
      progress(
        isRepair ? "repairing" : "filling",
        { done: done2, total: todo.length, detail: d.label }
      );
      done2++;
      const fieldStart = clock.now();
      if (d.action === DOCUMENT) {
        const result2 = await attachDocument(d, ctx, progress);
        clock.field({ label: d.label, kind: "file", ms: clock.now() - fieldStart, outcome: result2.ok ? "ok" : "failed" });
        d.outcome = result2.ok ? "ok" : "failed";
        d.shown = result2.shown || "";
        d.formRead = !!result2.formRead;
        if (!result2.ok) {
          d.action = ASK;
          d.reason = "attach this one yourself";
        }
        continue;
      }
      const result = await applyDecision(d);
      clock.field({
        label: d.label,
        kind: d.row && d.row.kind,
        ms: clock.now() - fieldStart,
        outcome: result.outcome
      });
      d.outcome = result.outcome;
      d.shown = result.shown;
      keepListRead(d);
      if (result.ok) {
        if (d.key) state.registry[d.key] = d.value;
      } else if (!isRepair) {
      }
    }
    if (isRepair) {
      for (const d of todo) {
        if (d.outcome !== "ok") {
          d.action = ASK;
          d.reason = outcomeReason(d);
          const picklist = d.row && picklistButton(d.row.el);
          if (picklist) {
            setText(d.row.el, "");
            if (!d.row.required) {
              d.action = SKIP;
              d.value = "";
              d.reason = "optional \u2014 nothing to choose from on this form";
            }
          }
        }
      }
    }
    return decisions;
  }
  async function redecideFailedSaved(decisions, ctx, progress) {
    const failed = decisions.filter((d) => d.source === "saved_answer" && d.outcome && d.outcome !== "ok" && d.row);
    if (!failed.length) return;
    const toWrite = [];
    await sleep(TIMING.settleMs);
    for (const d of failed) {
      const shapes = [d.value].concat(d.readFirst && d.readFirst.picked ? [d.readFirst.picked] : []);
      if (await settlesTo(d.row, shapes, 0)) {
        d.outcome = "ok";
        if (d.key) state.registry[d.key] = d.value;
        continue;
      }
      const sig = questionSignature(d.row.label);
      const others = (ctx && ctx.savedSensitive || []).filter((s) => questionSignature(s.question) !== sig);
      const [fresh] = decide([d.row], Object.assign({}, ctx, { savedSensitive: others }), null, state);
      fresh.redecided = true;
      if (d.savedFrom) fresh.setAside = d.savedFrom;
      if (!(fresh.options && fresh.options.length) && d.options && d.options.length) fresh.options = d.options;
      decisions[decisions.indexOf(d)] = fresh;
      if (fresh.action === FILL || fresh.action === SUGGEST) {
        toWrite.push(fresh);
      } else if (picklistButton(d.row.el)) {
        setText(d.row.el, "");
      }
    }
    if (toWrite.length) await writeAll(toWrite, ctx, progress, true);
  }
  function keepListRead(d) {
    const rf = d.readFirst;
    if (!rf) return;
    if (rf.labels && rf.labels.length && !(d.options && d.options.length)) {
      d.options = rf.labels.map((l) => ({ value: l, label: l }));
    }
    if (rf.variant && d.savedFrom) d.savedFrom = Object.assign({}, d.savedFrom, { options: rf.variant.options });
  }
  async function forgetSaved(decision) {
    const from = decision && (decision.savedFrom || decision.setAside);
    if (!from || !from.question) return { ok: false, error: "There is no saved answer to forget here." };
    const res = await send({ type: "AF_FORGET_ANSWER", payload: {
      question: from.question,
      options: (from.options || []).slice(0, 300)
    } });
    if (!res || !res.data) {
      const error = res && res.error;
      return { ok: false, error: !error || /context invalidated/i.test(error) ? "The extension was reloaded \u2014 refresh this page and try again." : error };
    }
    decision.savedFrom = null;
    decision.setAside = null;
    decision.forgotten = true;
    decision.reason = "forgotten \u2014 this answer won't be used again";
    return { ok: true };
  }
  function outcomeReason(d) {
    switch (d.outcome) {
      case "rejected":
        return `the form rejected "${d.value}"`;
      case "empty":
        return "we could not get this to stick";
      case "mismatch":
        return `the form shows "${d.shown}" instead`;
      default:
        return "we could not fill this one";
    }
  }
  var attachedThisRun = /* @__PURE__ */ new Set();
  var resumeUsed = { kind: "", fallback: "" };
  async function attachDocument(decision, ctx, progress) {
    const slot = decision.slot;
    if (slot && attachedThisRun.has(slot)) {
      console.info(`[TailorCV] ${slot} already attached this run \u2014 skipping "${decision.label}"`);
      return { ok: true, shown: "already attached" };
    }
    console.info(`[TailorCV] attaching ${slot || "a document"} to "${decision.label}"`);
    const tailored = slot === "resume" && ctx && ctx.resumeId ? String(ctx.resumeId) : "";
    if (tailored && ctx.resumePending && typeof progress === "function") progress("tailoring", {});
    const res = await send(tailored ? { type: "AF_GET_RESUME_FILE", doc: slot, resumeId: tailored } : { type: "AF_GET_RESUME_FILE", doc: slot });
    if (res.error || !res.data || !res.data.base64) {
      return { ok: false, shown: "" };
    }
    if (slot === "resume") {
      resumeUsed = { kind: res.data.tailored ? "tailored" : "base", fallback: res.data.fallback || "" };
    }
    const { base64, filename, mime } = res.data;
    let file;
    try {
      file = fileFromBase64(base64, filename, mime);
    } catch (e) {
      return { ok: false, shown: "" };
    }
    const target = decision.row.el;
    const reading = isProfileImport(decision.row) || decision.slot === "resume" && formReadsResume(target) ? watchResumeReading(target) : null;
    if (decision.row.dropOnly) {
      const dropped = dropFile(target, file);
      if (slot && dropped) attachedThisRun.add(slot);
      await sleep(TIMING.settleMs + 120);
      return { ok: false, shown: dropped ? `${file.name} (check it attached)` : "" };
    }
    const set = attachFile(target, file);
    if (slot) attachedThisRun.add(slot);
    if (!set) {
      const zone = findDropZone(target);
      if (zone) dropFile(zone, file);
    }
    const deadline = Date.now() + TIMING.uploadConfirmMs;
    let attached = false;
    await sleep(TIMING.settleMs + 120);
    for (; ; ) {
      attached = !!(target.files && target.files.length) || hasUploadedFile(target);
      if (attached || Date.now() >= deadline) break;
      await sleep(150);
    }
    const formRead = reading ? await reading.wait() : await waitWhileReadingResume(target);
    return { ok: attached, shown: attached ? file.name : "", formRead };
  }
  async function attachSfDocuments(ctx, progress) {
    const out = [];
    for (const box of attachmentBoxes()) {
      if (boxHasFile(box.field)) continue;
      const row = {
        key: `sf-document-${box.slot}`,
        el: box.field,
        members: [],
        kind: "file",
        label: box.label,
        ident: box.label,
        value: "",
        filled: false,
        invalid: false,
        required: box.required,
        options: [],
        readable: true,
        documentSlot: box.slot,
        hints: {}
      };
      const [d] = decide([row], ctx, null, state);
      out.push(d);
      if (d.action !== DOCUMENT) continue;
      progress("filling", { detail: box.label });
      const input = await openUploadInput(box.field);
      let ok = false;
      if (input) {
        row.el = input;
        await writeAll([d], ctx, progress);
        ok = d.outcome === "ok" && await waitForUpload(box.field, TIMING.uploadConfirmMs * 5);
      }
      row.el = box.field;
      if (!ok) {
        d.action = ASK;
        d.outcome = "failed";
        d.reason = "attach this one yourself";
      }
    }
    return out;
  }
  async function waitWhileReadingResume(input) {
    await sleep(TIMING.resumeParseStartMs);
    if (!input || !input.isConnected || !input.disabled) return false;
    console.info("[TailorCV] the form is reading the resume \u2014 waiting for it to finish before filling on");
    const deadline = Date.now() + TIMING.resumeParseMaxMs;
    while (input.isConnected && input.disabled && Date.now() < deadline) await sleep(250);
    await sleep(TIMING.settleMs + 300);
    return true;
  }
  function watchResumeReading(input) {
    const doc = input && input.ownerDocument || globalThis.document;
    const block = input && input.closest && input.closest(".apply-flow-profile-import") || ancestor(input, 3);
    const root = input && input.closest && input.closest("form") || doc.body;
    const before = new Set(readingSigns(input, block));
    const values = fieldSnapshot(root);
    const signNow = () => readingSigns(input, block).some((el) => !before.has(el));
    return {
      async wait() {
        const start = Date.now();
        let seen = "";
        while (Date.now() - start < TIMING.resumeParseDetectMs) {
          if (signNow()) {
            seen = "it shows it is busy";
            break;
          }
          if (fieldSnapshot(root) !== values) {
            seen = "its fields are changing";
            break;
          }
          await sleep(150);
        }
        if (!seen) {
          console.info(`[TailorCV] no sign of the form reading the resume in ${Date.now() - start} ms \u2014 filling on`);
          return false;
        }
        console.info(`[TailorCV] the form is reading the resume (${seen}, after ${Date.now() - start} ms) \u2014 waiting for it to finish before filling on`);
        const deadline = start + TIMING.resumeParseMaxMs;
        while (signNow() && Date.now() < deadline) await sleep(250);
        let last = fieldSnapshot(root);
        let stillSince = Date.now();
        while (Date.now() < deadline && Date.now() - stillSince < TIMING.resumeParseQuietMs) {
          await sleep(150);
          const now2 = fieldSnapshot(root);
          if (now2 !== last) {
            last = now2;
            stillSince = Date.now();
          }
        }
        console.info(`[TailorCV] the form finished reading the resume after ${Date.now() - start} ms`);
        return true;
      }
    };
  }
  var AUTOFILL_HINT_RE = /\bauto-?\s?fill|\bpre-?\s?fill|\bpars(e|es|ing)\b|\bpopulate/i;
  function formReadsResume(input) {
    if (!input) return false;
    try {
      if (input.closest(".resume-upload-wrapper")) return true;
      const doc = input.ownerDocument || globalThis.document;
      if (doc.querySelector('[atm-id="resume-button"]')) return true;
    } catch (e) {
    }
    const near = ancestor(input, 4);
    return !!near && AUTOFILL_HINT_RE.test(String(near.textContent || "").slice(0, 2e3));
  }
  function ancestor(el, levels) {
    let node = el;
    for (let i = 0; i < levels && node && node.parentElement; i++) node = node.parentElement;
    return node || null;
  }
  var BUSY_SELECTOR = '[aria-busy="true"], [role="progressbar"], [class*="spinner" i], [class*="loading" i], [class*="progress" i], button[disabled], input[disabled]';
  function readingSigns(input, block) {
    const out = [];
    if (input && input.isConnected && input.disabled) out.push(input);
    const doc = input && input.ownerDocument || globalThis.document;
    const reading = doc.querySelector('apply-flow-section[aria-hidden="true"]');
    if (reading) out.push(reading);
    if (!block || !block.isConnected) return out;
    for (const el of block.querySelectorAll(BUSY_SELECTOR)) {
      if (el !== input && drawn(el)) out.push(el);
    }
    if (block.getAttribute && block.getAttribute("aria-busy") === "true") out.push(block);
    return out;
  }
  function drawn(el) {
    if (el.closest("[hidden]")) return false;
    try {
      const style = (el.ownerDocument.defaultView || globalThis).getComputedStyle(el);
      return style.display !== "none" && style.visibility !== "hidden";
    } catch (e) {
      return true;
    }
  }
  function fieldSnapshot(root) {
    if (!root) return "";
    const parts = [];
    for (const el of root.querySelectorAll("input, select, textarea")) {
      const type = (el.type || "").toLowerCase();
      if (type === "file" || type === "hidden" || isOwnUi(el)) continue;
      parts.push(type === "checkbox" || type === "radio" ? el.checked ? "1" : "0" : String(el.value || ""));
    }
    for (const el of root.querySelectorAll('[aria-checked="true"], [aria-selected="true"]')) {
      if (!isOwnUi(el)) parts.push((el.textContent || "").trim());
    }
    return parts.join("");
  }
  async function answerField(decision, value, remember) {
    decision.value = String(value == null ? "" : value);
    if (decision.readFirst) decision.readFirst = { key: "", stored: decision.value };
    decision.candidates = [];
    decision.place = null;
    decision.drill = null;
    decision.hierarchy = null;
    const result = await applyDecision(decision);
    decision.outcome = result.outcome;
    decision.shown = result.shown;
    if (result.ok) {
      decision.action = FILL;
      decision.source = "you";
      decision.confidence = 1;
      decision.reason = "you answered this";
      if (decision.key) {
        state.registry[decision.key] = decision.value;
        state.answeredByUser[decision.key] = decision.value;
        if (!state.userEdited.includes(decision.key)) state.userEdited.push(decision.key);
      }
      await saveState();
    } else {
      decision.reason = outcomeReason(decision);
    }
    if (remember && result.ok && storable(decision.label, decision.sensitive, decision.employer) && !isNeverFill(decision.label) && !looksSecret(decision.value)) {
      const res = await send({ type: "AF_SAVE_ANSWERS", payload: { answers: [
        {
          question: decision.label,
          answer: decision.value,
          options: optionLabels(decision),
          profile_key: decision.profileKey || ""
        }
      ] } });
      const filled = res && res.data && res.data.profile_filled || [];
      if (decision.profileKey && filled.includes(decision.profileKey)) {
        decision.reason = "you answered this \xB7 saved to your profile";
        await saveState();
      }
    }
    return result;
  }
  function optionLabels(d) {
    const options = d.options && d.options.length ? d.options : d.row && d.row.options || [];
    return options.map((o) => typeof o === "string" ? o : o && o.label || "").filter(Boolean).slice(0, 300);
  }
  async function rememberAnswers(items) {
    const answers = (items || []).filter((i) => i && i.question && i.answer).map((i) => ({
      question: i.question,
      answer: i.answer,
      options: i.options || [],
      profile_key: i.profile_key || ""
    })).slice(0, 25);
    if (!answers.length) return { saved: 0 };
    const res = await send({ type: "AF_SAVE_ANSWERS", payload: { answers } });
    if (res && res.data) return res.data;
    const reloaded = "The extension was reloaded \u2014 refresh this page and try again.";
    const error = res && res.error;
    return { saved: 0, error: !error || /context invalidated/i.test(error) ? reloaded : error };
  }

  // src/autofill/ui.js
  var ui_exports = {};
  __export(ui_exports, {
    PHASE_TEXT: () => PHASE_TEXT,
    clearHighlights: () => clearHighlights,
    displayDate: () => displayDate,
    highlight: () => highlight,
    jumpTo: () => jumpTo,
    renderAgent: () => renderAgent,
    renderReady: () => renderReady,
    renderResults: () => renderResults,
    renderRunning: () => renderRunning,
    setPhase: () => setPhase
  });
  var probe5 = () => globalThis.__tcvFieldProbe;
  var HIGHLIGHT_STYLE_ID = "tailorcv-af-styles";
  var HIGHLIGHT_CSS = `
.tcv-af-hl { outline: 2px solid rgba(79,127,255,0.9) !important;
  outline-offset: 2px !important; border-radius: 4px !important; }
.tcv-af-hl-ok { outline-color: rgba(74,222,128,0.9) !important; }
.tcv-af-hl-review { outline-color: rgba(252,211,77,0.95) !important; }
.tcv-af-hl-ask { outline-color: rgba(96,165,250,0.95) !important; }
.tcv-af-hl-bad { outline-color: rgba(248,113,113,0.95) !important; }
@keyframes tcvAfPulse {
  0%, 100% { outline-color: rgba(79,127,255,0.25); }
  50% { outline-color: rgba(79,127,255,1); }
}
.tcv-af-pulse { animation: tcvAfPulse 0.6s ease-in-out 2 !important; }
`;
  function ensureHighlightStyles() {
    const doc = globalThis.document;
    if (doc.getElementById(HIGHLIGHT_STYLE_ID)) return;
    const style = doc.createElement("style");
    style.id = HIGHLIGHT_STYLE_ID;
    style.textContent = HIGHLIGHT_CSS;
    (doc.head || doc.documentElement).appendChild(style);
  }
  function esc(s) {
    const d = globalThis.document.createElement("div");
    d.textContent = s == null ? "" : String(s);
    return d.innerHTML;
  }
  var highlighted = [];
  var HL_CLASS = {
    [FILL]: "tcv-af-hl-ok",
    [SUGGEST]: "tcv-af-hl-review",
    [ASK]: "tcv-af-hl-ask",
    [PROFILE]: "tcv-af-hl-ask",
    [DOCUMENT]: "tcv-af-hl-ok"
  };
  function highlight(decisions) {
    clearHighlights();
    ensureHighlightStyles();
    const p = probe5();
    for (const d of decisions || []) {
      if (d.action === SKIP) continue;
      const el = d.row && d.row.el;
      if (!el || !el.isConnected) continue;
      const node = p && p.fieldWrapper(el) || el;
      const cls = d.outcome && d.outcome !== "ok" && d.value ? "tcv-af-hl-bad" : HL_CLASS[d.action];
      if (!cls) continue;
      node.classList.add("tcv-af-hl", cls);
      highlighted.push([node, cls]);
    }
  }
  function clearHighlights() {
    for (const [node, cls] of highlighted) {
      try {
        node.classList.remove("tcv-af-hl", cls, "tcv-af-pulse");
      } catch (e) {
      }
    }
    highlighted = [];
  }
  function jumpTo(decision) {
    const p = probe5();
    const el = decision.row && decision.row.el;
    if (!el || !el.isConnected) return;
    const node = p && p.fieldWrapper(el) || el;
    try {
      node.scrollIntoView({ block: "center", behavior: "smooth" });
    } catch (e) {
    }
    ensureHighlightStyles();
    node.classList.add("tcv-af-hl", "tcv-af-pulse");
    setTimeout(() => {
      try {
        node.classList.remove("tcv-af-pulse");
      } catch (e) {
      }
    }, 1400);
  }
  var GROUPS = [
    { action: FILL, title: "Filled", badge: "ok", icon: "\u2713" },
    { action: SUGGEST, title: "Needs your review", badge: "review", icon: "!" },
    { action: DOCUMENT, title: "Attached", badge: "ok", icon: "\u2713" },
    { action: ASK, title: "Needs your answer", badge: "ask", icon: "?" },
    { action: PROFILE, title: "Set once in your profile", badge: "ask", icon: "?" },
    // Left exactly as the ATS filled them from the resume (Oracle's profile
    // import). Listed so a misread value is easy to spot; never overwritten.
    {
      title: "Filled by the form from your resume \u2014 check these",
      badge: "review",
      icon: "\u2713",
      match: (d) => d.byForm
    }
  ];
  var SOURCE_LABEL = {
    profile: "your profile",
    saved_answer: "a saved answer",
    ai: "AI",
    ai_written: "AI, written for this job",
    ai_forced: "AI, from your resume",
    standard: "a standard answer",
    you: "you"
  };
  function renderReady(body, form, ctx, handlers, extra) {
    const count = (form && form.fields || []).length;
    const blockers = ctx && ctx.blockers || [];
    const quotaOut = ctx && ctx.quota && ctx.quota.exhausted;
    const page = extra && extra.page || 0;
    body.innerHTML = `
    <div class="tcv-af-panel">
      <div class="tcv-card tcv-job-card">
        <div class="tcv-job-main">
          <div class="tcv-job-avatar">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>
          </div>
          <div class="tcv-job-text">
            <div class="tcv-job-title">${page > 1 ? `Page ${esc(page)} of this application` : "Application form detected"}</div>
            <div class="tcv-job-meta">${form && form.sectionsClosed ? "Questions in closed sections" : `${esc(count)} field${count === 1 ? "" : "s"} on this page`}${form && form.ats && form.ats !== "generic" ? ` \xB7 ${esc(form.ats)}` : ""}</div>
          </div>
        </div>
      </div>
      ${form && form.tilesOnly ? `
        <div class="tcv-af-note">
          This step lists your Education and Experience entries. Autofill opens
          each one the form marks as needing a fix, fills it from your profile,
          and saves it.
        </div>` : form && form.sectionsClosed ? `
        <div class="tcv-af-note">
          This form keeps its questions in closed sections. Autofill opens them,
          then fills what it can.
        </div>` : !count ? `
        <div class="tcv-af-note">
          No fields found on this step yet. If a section opens with <b>Add</b>
          (Work Experience, Education), open it first, then autofill this page.
        </div>` : ""}
      ${handlers.onSetupProfile ? `
        <div class="tcv-af-note tcv-af-setup">
          Set up your profile once (about 5 minutes) \u2014 autofill answers every
          application from it. <a href="#" id="tcvAfSetupProfile">Set up profile \u2192</a>
        </div>` : ""}
      ${quotaOut ? `
        <div class="tcv-af-note">
          You've used your free autofills. <a href="#" id="tcvAfUpgrade">Upgrade to Pro \u2192</a>
        </div>` : handlers.onAgentContinue ? `
        <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvAfAgentContinueBtn">Continue with agent <span aria-hidden="true">\u25B8</span></button>
        <button class="tcv-btn tcv-btn-outline-accent" id="tcvAfFillBtn">${page > 1 ? "Autofill this page" : "Autofill this application"}</button>` : `
        <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvAfFillBtn">${page > 1 ? "Autofill this page" : "Autofill this application"} <span aria-hidden="true">\u25B8</span></button>
        ${handlers.onAgent && !(form && (form.ats === "workday" || form.ats === "oracle")) ? `
        <button class="tcv-btn tcv-btn-outline-accent" id="tcvAfAgentBtn">\u23E9 Apply with agent</button>` : form && (form.ats === "workday" || form.ats === "oracle") && handlers.onAutoApply ? `
        <button class="tcv-btn tcv-btn-outline-accent" id="tcvAfAutoBtn">\u23E9 Auto-apply all pages</button>` : ""}`}
      <button class="tcv-btn tcv-btn-outline-accent" id="tcvAfTailorBtn"><svg class="tcv-ico" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/></svg>Tailor my resume for this job</button>
    </div>`;
    const fill = body.querySelector("#tcvAfFillBtn");
    if (fill) fill.addEventListener("click", () => handlers.onFill());
    const auto = body.querySelector("#tcvAfAutoBtn");
    if (auto) auto.addEventListener("click", () => handlers.onAutoApply());
    const agent = body.querySelector("#tcvAfAgentBtn");
    if (agent) agent.addEventListener("click", () => handlers.onAgent());
    const agentGo = body.querySelector("#tcvAfAgentContinueBtn");
    if (agentGo) agentGo.addEventListener("click", () => {
      agentGo.disabled = true;
      handlers.onAgentContinue();
    });
    const tailor = body.querySelector("#tcvAfTailorBtn");
    if (tailor) tailor.addEventListener("click", (e) => {
      e.preventDefault();
      handlers.onTailor();
    });
    bindLink(body, "#tcvAfProfileLink", handlers.onOpenProfile);
    bindLink(body, "#tcvAfSetupProfile", handlers.onSetupProfile);
    bindLink(body, "#tcvAfUpgrade", handlers.onUpgrade);
  }
  function bindLink(body, selector, fn) {
    const el = body.querySelector(selector);
    if (el && typeof fn === "function") {
      el.addEventListener("click", (e) => {
        e.preventDefault();
        fn();
      });
    }
  }
  function renderResults(body, result, ctx, handlers) {
    const decisions = result.decisions || [];
    const counts = decisions.length ? summarize(decisions) : result.counts || {};
    const filled = (counts[FILL] || 0) + (counts[DOCUMENT] || 0);
    const byForm = decisions.filter((d) => d.byForm).length;
    const still = wasDone(body);
    const auto = handlers.auto || null;
    const doneFirst = !!(auto && auto.state === "done");
    body.innerHTML = `
    <div class="tcv-af-panel">
      ${doneFirst ? autoBannerHtml(auto, decisions, still) : ""}
      ${summaryHtml(filled, decisions.length, [
      byForm ? pill("review", `${byForm} from your resume`) : "",
      counts[SUGGEST] ? pill("review", `${counts[SUGGEST]} to review`) : "",
      counts[ASK] ? pill("ask", `${counts[ASK]} need you`) : "",
      counts[PROFILE] ? pill("ask", `${counts[PROFILE]} for your profile`) : ""
    ])}
      ${result.page > 1 ? `<div class="tcv-source">Page ${esc(result.page)} of this application</div>` : ""}
      ${doneFirst ? "" : autoBannerHtml(auto, decisions, still)}
      <button class="tcv-btn tcv-btn-start" id="tcvAfRerun"><svg class="tcv-ico" viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 11-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>Autofill this page</button>
      ${result.serverError ? `<div class="tcv-af-note">${esc(result.serverError)}</div>` : ""}
      ${result.opaqueHosts ? `<div class="tcv-af-note tcv-af-note-quiet">
        ${esc(result.opaqueHosts)} field group(s) on this page are built in a way
        we can't read \u2014 check those by hand.</div>` : ""}
      <div id="tcvAfBody">${GROUPS.map((g) => groupHtml(g, decisions)).join("")}</div>
      ${auto && auto.pages ? earlierPagesHtml(auto.pages, auto.currentKey) : ""}
      ${auto && auto.steps && auto.steps.length ? stepsFoldHtml(auto.steps) : ""}
      ${handlers.onNext ? `<div class="tcv-af-next-bar">
        <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvAfNext">Continue to the next page <span aria-hidden="true">\u25B8</span></button>
      </div>` : ""}
    </div>`;
    const bar = body.querySelector(".tcv-af-sum-bar span");
    if (bar) bar.style.setProperty("width", `${bar.dataset.pct || 0}%`, "important");
    const nextBtn = body.querySelector("#tcvAfNext");
    if (nextBtn) {
      nextBtn.addEventListener("click", async () => {
        nextBtn.disabled = true;
        nextBtn.textContent = "Moving to the next page\u2026";
        const res = await handlers.onNext();
        if (!res || !res.ok) {
          nextBtn.disabled = false;
          nextBtn.innerHTML = 'Continue to the next page <span aria-hidden="true">\u25B8</span>';
        }
      });
    }
    wireRows(body, decisions, ctx, handlers);
    wireAutoBanner(body, handlers.auto);
    const rerun = body.querySelector("#tcvAfRerun");
    if (rerun) rerun.addEventListener("click", () => handlers.onFill());
    bindLink(body, "#tcvAfEditProfile", handlers.onOpenProfile);
    if (decisions.length && decisions[0].row) highlight(decisions);
    offerToRemember(body, result, handlers);
  }
  function autoBannerHtml(auto, decisions, still) {
    if (!auto) return "";
    const blockers = auto.blockers || [];
    const list = blockers.length ? `<ul class="tcv-af-auto-list">${blockers.map((b) => {
      const i = decisions.indexOf(b.decision);
      return `<li>${esc(b.label)} \u2014 ${esc(b.reason)}${i >= 0 ? ` <a href="#" class="tcv-af-jump" data-index="${i}">show</a>` : ""}</li>`;
    }).join("")}</ul>` : "";
    const title = auto.state === "done" ? "\u2713 Ready to submit" : auto.state === "paused" ? `\u23F8 Auto-apply paused${blockers.length ? ` \u2014 ${blockers.length} field${blockers.length === 1 ? "" : "s"} need${blockers.length === 1 ? "s" : ""} you` : ""}` : "Auto-apply stopped";
    return `
    <div class="tcv-af-auto tcv-af-auto-${esc(auto.state || "paused")}" id="tcvAfAuto">
      ${cardTitle(auto.state === "done", title, still)}
      ${auto.job && auto.job.role ? `<div class="tcv-af-auto-msg tcv-agent-job">${esc(auto.job.role)}${auto.job.company ? ` \xB7 ${esc(auto.job.company)}` : ""}</div>` : ""}
      ${auto.message ? `<div class="tcv-af-auto-msg">${esc(auto.message)}</div>` : ""}
      ${list}
      ${auto.state === "paused" ? `
        <div class="tcv-af-auto-actions">
          <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvAfAutoContinue">Continue auto-apply \u25B8</button>
          <button class="tcv-btn tcv-btn-outline-accent" id="tcvAfAutoStop">Stop</button>
        </div>` : ""}
    </div>`;
  }
  function wireAutoBanner(body, auto) {
    if (!auto) return;
    const go = body.querySelector("#tcvAfAutoContinue");
    if (go && auto.onContinue) go.addEventListener("click", () => auto.onContinue());
    const stop = body.querySelector("#tcvAfAutoStop");
    if (stop && auto.onStop) stop.addEventListener("click", () => auto.onStop());
  }
  function pill(kind, text) {
    return `<span class="tcv-af-summary-pill tcv-af-${esc(kind)}">${esc(text)}</span>`;
  }
  function summaryHtml(filled, total, pills) {
    const pct = total ? Math.round(filled / total * 100) : 0;
    const rest = pills.filter(Boolean).join("");
    return `
      <div class="tcv-af-summary" id="tcvAfSummary">
        <div class="tcv-af-sum-line">
          <span><b>${esc(filled)} filled</b> of ${esc(total)} field${total === 1 ? "" : "s"}</span>
          <span class="tcv-af-sum-pct">${esc(pct)}%</span>
        </div>
        <div class="tcv-af-sum-bar"><span data-pct="${esc(pct)}"></span></div>
        ${rest ? `<div class="tcv-af-sum-rest">${rest}</div>` : ""}
      </div>`;
  }
  function groupHtml(group, decisions) {
    const rows = decisions.filter(group.match || ((d) => d.action === group.action));
    if (!rows.length) return "";
    return `
    <div class="tcv-af-group tcv-af-group-${esc(group.badge)}">
      <div class="tcv-af-group-title">${esc(group.title)} \xB7 ${rows.length}</div>
      ${rows.map((d) => rowHtml(group, d, decisions.indexOf(d))).join("")}
    </div>`;
  }
  function displayDate(text) {
    const s = String(text || "").trim();
    const pad2 = (n) => String(n).padStart(2, "0");
    let m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(s);
    if (m) return m[3] ? `${pad2(m[2])}-${pad2(m[3])}-${m[1]}` : `${pad2(m[2])}-${m[1]}`;
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m) return `${pad2(m[1])}-${pad2(m[2])}-${m[3]}`;
    m = /^(\d{1,2})\/(\d{4})$/.exec(s);
    if (m) return `${pad2(m[1])}-${m[2]}`;
    return s;
  }
  function rowHtml(group, d, index) {
    const needsInput = d.action === ASK && d.kind !== "file" && !d.slot;
    const value = d.kind === "date-parts" ? displayDate(d.shown || d.value) : d.shown || d.value;
    return `
    <div class="tcv-af-row" data-index="${index}">
      <div class="tcv-af-row-head">
        <span class="tcv-af-badge tcv-af-${esc(group.badge)}">${esc(group.icon)}</span>
        <span class="tcv-af-row-label">${esc(d.label || "(unlabelled field)")}</span>
        <a href="#" class="tcv-af-jump" data-index="${index}">show</a>
      </div>
      ${value ? `<div class="tcv-af-row-value">${esc(truncate2(value, 120))}</div>` : ""}
      ${d.source ? `<div class="tcv-af-row-src">from ${esc(SOURCE_LABEL[d.source] || d.source)}${d.reason ? ` \xB7 ${esc(d.reason)}` : ""}</div>` : d.reason ? `<div class="tcv-af-row-src">${esc(d.reason)}</div>` : ""}
      ${savedControlsHtml(d, index)}
      ${needsInput ? askFormHtml(d, index) : ""}
    </div>`;
  }
  function savedControlsHtml(d, index) {
    if (d.forgotten) return "";
    const fromSaved = d.source === "saved_answer" && (d.action === FILL || d.action === SUGGEST) && d.savedFrom;
    return `${fromSaved ? `
      <div class="tcv-af-row-src tcv-af-saved">
        <a href="#" class="tcv-af-change" data-index="${index}">Change</a> \xB7
        <a href="#" class="tcv-af-forget" data-index="${index}">Forget</a>
      </div>
      <div class="tcv-af-change-form" data-index="${index}" hidden>${askFormHtml(d, index)}</div>` : ""}${d.setAside && !fromSaved ? `
      <div class="tcv-af-row-src tcv-af-aside">
        Your saved answer "${esc(truncate2(d.setAside.answer, 60))}" isn't on this list \u2014 kept for
        forms with the list you saved it on. \xB7
        <a href="#" class="tcv-af-forget" data-index="${index}">Forget it</a>
      </div>` : ""}`;
  }
  function askFormHtml(d, index) {
    const options = (d.options || []).map((o) => typeof o === "string" ? o : o.label).filter(Boolean);
    const control = options.length && options.length <= 40 ? `<select class="tcv-af-ask-select" data-index="${index}">
         <option value="">Choose\u2026</option>
         ${options.map((o) => `<option value="${esc(o)}">${esc(o)}</option>`).join("")}
       </select>` : `<input class="tcv-af-ask-input" data-index="${index}" type="text"
              placeholder="Your answer">`;
    const neverSaved = d.sensitive && !STORABLE_SENSITIVE.has(d.sensitive);
    return `
    <div class="tcv-af-ask-form">
      ${control}
      ${neverSaved ? `
      <div class="tcv-af-remember">Used on this form only \u2014 never saved.</div>` : `
      <label class="tcv-af-remember">
        <input type="checkbox" class="tcv-af-remember-box" data-index="${index}" checked>
        Remember this answer
      </label>`}
      <button class="tcv-btn tcv-btn-outline tcv-af-ask-save" data-index="${index}">
        Save &amp; fill
      </button>
    </div>`;
  }
  function truncate2(s, n) {
    const t = String(s == null ? "" : s);
    return t.length <= n ? t : `${t.slice(0, n - 1)}\u2026`;
  }
  function wireRows(body, decisions, ctx, handlers) {
    for (const link of body.querySelectorAll(".tcv-af-change")) {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        const form = body.querySelector(`.tcv-af-change-form[data-index="${link.dataset.index}"]`);
        if (form) form.hidden = !form.hidden;
      });
    }
    for (const link of body.querySelectorAll(".tcv-af-forget")) {
      link.addEventListener("click", async (e) => {
        e.preventDefault();
        const index = Number(link.dataset.index);
        const d = decisions[index];
        if (!d || link.dataset.busy) return;
        link.dataset.busy = "1";
        link.textContent = "Forgetting\u2026";
        const res = d.row ? await forgetSaved(d) : await handlers.onForget(index);
        if (res && res.ok) {
          handlers.onRefresh();
          return;
        }
        delete link.dataset.busy;
        link.textContent = "Forget";
        const note2 = globalThis.document.createElement("div");
        note2.className = "tcv-af-row-src";
        note2.textContent = res && res.error || "Could not forget that answer.";
        link.parentNode.appendChild(note2);
      });
    }
    for (const link of body.querySelectorAll(".tcv-af-jump")) {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        const index = Number(link.dataset.index);
        const d = decisions[index];
        if (!d) return;
        if (d.row) jumpTo(d);
        else if (handlers.onJump) handlers.onJump(index);
      });
    }
    for (const btn of body.querySelectorAll(".tcv-af-ask-save")) {
      btn.addEventListener("click", async () => {
        const index = Number(btn.dataset.index);
        const d = decisions[index];
        if (!d) return;
        const input = body.querySelector(
          `.tcv-af-ask-input[data-index="${index}"], .tcv-af-ask-select[data-index="${index}"]`
        );
        const value = input ? String(input.value || "").trim() : "";
        if (!value) return;
        const rememberBox = body.querySelector(`.tcv-af-remember-box[data-index="${index}"]`);
        const remember = rememberBox ? rememberBox.checked : false;
        btn.disabled = true;
        btn.textContent = "Saving\u2026";
        const res = d.row ? await answerField(d, value, remember) : await handlers.onAnswer(index, value, remember);
        if (res && res.ok) {
          handlers.onRefresh();
        } else {
          btn.disabled = false;
          btn.textContent = "Save & fill";
          const row = btn.closest(".tcv-af-row");
          if (row) {
            const note2 = globalThis.document.createElement("div");
            note2.className = "tcv-af-row-src";
            note2.textContent = res && res.reason || d.reason || "That did not take \u2014 try filling it directly.";
            row.appendChild(note2);
          }
        }
      });
    }
  }
  function offerToRemember(body, result, handlers) {
    const decisions = result.decisions || [];
    const local = !!(decisions.length && decisions[0].row);
    const learnable = result.learnable || (local ? learnableAnswers(decisions) : []);
    if (!learnable.length) return;
    const host = body.querySelector("#tcvAfBody");
    if (!host) return;
    const box = globalThis.document.createElement("div");
    box.className = "tcv-af-group";
    box.innerHTML = `
    <div class="tcv-af-group-title">Remember for next time \xB7 ${learnable.length}</div>
    <div class="tcv-af-row">
      <div class="tcv-af-row-src">
        You answered ${learnable.length} question${learnable.length === 1 ? "" : "s"} we
        didn't have. Save ${learnable.length === 1 ? "it" : "them"} for future applications?
      </div>
      <div class="tcv-af-row-value">${learnable.map((l) => esc(truncate2(l.question, 70))).join("<br>")}</div>
      <button class="tcv-btn tcv-btn-outline" id="tcvAfRemember">Save ${learnable.length === 1 ? "answer" : "answers"}</button>
    </div>`;
    host.appendChild(box);
    const btn = box.querySelector("#tcvAfRemember");
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "Saving\u2026";
      const res = !local && handlers && handlers.onRemember ? await handlers.onRemember(learnable) : await rememberAnswers(learnable);
      if (res && res.saved) {
        const toProfile = (res.profile_filled || []).length;
        btn.textContent = `\u2713 Saved ${res.saved}` + (toProfile ? ` \xB7 ${toProfile} to your profile` : "");
        return;
      }
      btn.textContent = "Could not save";
      const why = res && res.error ? res.error : res && res.rejected ? "We don't store answers to sensitive questions \u2014 set these in your profile." : "Nothing was saved.";
      const note2 = globalThis.document.createElement("div");
      note2.className = "tcv-af-row-src";
      note2.textContent = why;
      btn.after(note2);
    });
  }
  var SCAN_DOC = `<div class="tcv-af-doc" role="progressbar" aria-label="Scanning">
  <i class="tcv-af-doc-h"></i>
  <i class="tcv-af-doc-l"></i><i class="tcv-af-doc-l"></i><i class="tcv-af-doc-l tcv-af-doc-s"></i>
  <i class="tcv-af-doc-f"></i><i class="tcv-af-doc-f"></i><i class="tcv-af-doc-f"></i>
  <i class="tcv-af-doc-b"></i>
  <span class="tcv-af-doc-scan"></span>
</div>`;
  function renderRunning(body, phase, auto) {
    body.innerHTML = `
    <div class="tcv-af-panel tcv-af-scan">
      ${SCAN_DOC}
      <div class="tcv-af-scan-title">${auto && auto.page ? `AI is applying \xB7 page ${esc(auto.page)}` : "AI is scanning this page"}</div>
      <div class="tcv-af-scan-sub" id="tcvAfPhase">${esc(phase || "Reading the form\u2026")}</div>
      ${auto && auto.onStop ? `<button class="tcv-btn tcv-btn-outline-accent" id="tcvAfAutoStop">${esc(auto.stopLabel || "Stop after this page")}</button>` : ""}
    </div>`;
    const stop = body.querySelector("#tcvAfAutoStop");
    if (stop) {
      stop.addEventListener("click", () => {
        stop.disabled = true;
        stop.textContent = auto.stoppingLabel || "Stopping after this page\u2026";
        auto.onStop();
      });
    }
  }
  function stepsHtml(steps) {
    if (!steps || !steps.length) return "";
    return `<ol class="tcv-agent-steps">${steps.map((s) => `
        <li><span class="tcv-agent-step-icon" aria-hidden="true">${esc(AGENT_ICON[s.kind] || "\xB7")}</span>
          <span>${esc(s.label)}${s.detail ? `<span class="tcv-agent-step-why">${esc(s.detail)}</span>` : ""}</span></li>`).join("")}
      </ol>`;
  }
  function stepsFoldHtml(steps) {
    return `
      <details class="tcv-af-fold tcv-agent-steps-fold">
        <summary>How the agent got here (${steps.length} step${steps.length === 1 ? "" : "s"})</summary>
        ${stepsHtml(steps)}
      </details>`;
  }
  function earlierPagesHtml(pages, currentKey) {
    const list = (pages || []).map((p, i) => ({ p, n: i + 1 })).filter((x) => x.p && x.p.key !== currentKey);
    if (!list.length) return "";
    return `
      <div class="tcv-af-pages">
        <div class="tcv-af-group-title">Earlier pages \xB7 ${list.length}</div>
        ${list.reverse().map(({ p, n }) => pageFoldHtml(p, n)).join("")}
      </div>`;
  }
  function pageFoldHtml(page, n) {
    const rows = page.rows || [];
    const filled = rows.filter((r) => r.action === FILL || r.action === DOCUMENT).length;
    const review = rows.filter((r) => r.action === SUGGEST || r.byForm).length;
    const need = rows.filter((r) => r.action === ASK || r.action === PROFILE).length;
    const groups = GROUPS.map((g) => {
      const mine = rows.filter(g.match || ((r) => r.action === g.action && !(g.action === FILL && r.byForm)));
      if (!mine.length) return "";
      return `
          <div class="tcv-af-group tcv-af-group-${esc(g.badge)}">
            <div class="tcv-af-group-title">${esc(g.title)} \xB7 ${mine.length}</div>
            ${mine.map((r) => `
            <div class="tcv-af-row tcv-af-row-past">
              <div class="tcv-af-row-head">
                <span class="tcv-af-badge tcv-af-${esc(g.badge)}">${esc(g.icon)}</span>
                <span class="tcv-af-row-label">${esc(r.label)}</span>
              </div>
              ${r.value ? `<div class="tcv-af-row-value">${esc(r.value)}</div>` : ""}
              ${r.source ? `<div class="tcv-af-row-src">from ${esc(SOURCE_LABEL[r.source] || r.source)}</div>` : r.reason ? `<div class="tcv-af-row-src">${esc(r.reason)}</div>` : ""}
            </div>`).join("")}
          </div>`;
    }).join("");
    return `
        <details class="tcv-af-fold tcv-af-page-fold">
          <summary>Page ${esc(n)}${page.title ? ` \u2014 ${esc(page.title)}` : ""} \xB7 ${esc(filled)} filled${review ? ` <span class="tcv-af-summary-pill tcv-af-review">${esc(review)} to review</span>` : ""}${need ? ` <span class="tcv-af-summary-pill tcv-af-ask">${esc(need)} need you</span>` : ""}</summary>
          ${groups}
          <div class="tcv-af-note tcv-af-note-quiet">To change one, go Back to this page on the form.</div>
        </details>`;
  }
  function doneTick(still) {
    return `<svg class="tcv-done-tick${still ? " tcv-done-tick-still" : ""}" viewBox="0 0 56 56" width="32" height="32" aria-hidden="true" focusable="false">
      <circle class="tcv-done-tick-disc" cx="28" cy="28" r="24.23"/>
      <path class="tcv-done-tick-mark" d="M18.39 27.17 26.2 33.88 40.73 18.99" pathLength="100"/>
    </svg>`;
  }
  function cardTitle(done2, text, still) {
    if (!done2) return `<div class="tcv-af-auto-title">${esc(text)}</div>`;
    return `<div class="tcv-af-auto-title tcv-af-auto-title-done">${doneTick(still)}<span>${esc(text.replace(/^✓\s*/, ""))}</span></div>`;
  }
  function wasDone(body) {
    try {
      return !!(body && body.querySelector(".tcv-af-auto-done"));
    } catch (e) {
      return false;
    }
  }
  var AGENT_TITLE = {
    running: "\u23E9 Applying",
    filling: "\u23E9 Applying \u2014 filling this page",
    paused: "\u23F8 Paused \u2014 needs you",
    done: "\u2713 Ready to submit",
    stopped: "Agent stopped",
    moved: "\u2197 Continuing in another tab"
  };
  var AGENT_ICON = {
    start: "\u25B8",
    click: "\u21B3",
    open: "\u2197",
    fill: "\u270E",
    filled: "\u2713",
    note: "\xB7",
    pause: "\u23F8",
    continue: "\u25B8",
    done: "\u2713",
    stop: "\u25A0"
  };
  function renderAgent(body, run, handlers) {
    const state2 = run && run.status || "running";
    const steps = run && run.steps || [];
    const job = run && run.job || {};
    const live = state2 === "running" || state2 === "filling";
    const blockers = run && run.blockers || [];
    const still = wasDone(body);
    body.innerHTML = `
    <div class="tcv-af-panel">
      <div class="tcv-af-auto tcv-af-auto-${esc(state2 === "filling" ? "running" : state2)}" id="tcvAgentCard">
        ${cardTitle(state2 === "done", AGENT_TITLE[state2] || AGENT_TITLE.running, still)}
        ${job.role ? `<div class="tcv-af-auto-msg tcv-agent-job">${esc(job.role)}${job.company ? ` \xB7 ${esc(job.company)}` : ""}</div>` : ""}
        ${run && run.message ? `<div class="tcv-af-auto-msg" id="tcvAgentMsg">${esc(run.message)}</div>` : ""}
        ${blockers.length ? `<ul class="tcv-af-auto-list">${blockers.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
        ${state2 === "paused" ? `
          <div class="tcv-af-auto-actions">
            <button class="tcv-btn tcv-btn-start tcv-btn-cta" id="tcvAgentContinue">Continue \u25B8</button>
            <button class="tcv-btn tcv-btn-outline-accent" id="tcvAgentStop">Stop</button>
          </div>` : live ? `
          <div class="tcv-af-auto-actions">
            <button class="tcv-btn tcv-btn-outline-accent" id="tcvAgentStop">Stop</button>
          </div>` : ""}
      </div>
      ${state2 === "done" && run && run.pages && run.pages.length ? earlierPagesHtml(run.pages, "") : ""}
      ${stepsHtml(steps)}
      <div class="tcv-af-note tcv-af-note-quiet">
        The agent never submits. It stops at the review page, and you click Submit.
      </div>
    </div>`;
    const go = body.querySelector("#tcvAgentContinue");
    if (go && handlers.onContinue) {
      go.addEventListener("click", () => {
        go.disabled = true;
        handlers.onContinue();
      });
    }
    const stop = body.querySelector("#tcvAgentStop");
    if (stop && handlers.onStop) {
      stop.addEventListener("click", () => {
        stop.disabled = true;
        handlers.onStop();
      });
    }
  }
  function setPhase(body, text) {
    const el = body.querySelector("#tcvAfPhase");
    if (el) el.textContent = text;
  }
  var PHASE_TEXT = {
    scanning: "Reading the form\u2026",
    reading: "Checking what the dropdowns offer\u2026",
    thinking: "Working out the answers\u2026",
    filling: "Filling the form\u2026",
    repairing: "Fixing what didn\u2019t take\u2026",
    resume: "Answering the required questions left, from your resume\u2026",
    tailoring: "Finishing your tailored resume for this job\u2026"
  };

  // src/autofill/capture.js
  var MAX_CHARS = 4e5;
  var EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
  var PHONE_RE = /\+?\d[\d\s().-]{6,}\d/g;
  function stripQuery(url) {
    try {
      const u = new URL(url, globalThis.location && globalThis.location.href);
      return `${u.origin}${u.pathname}`;
    } catch (e) {
      return "";
    }
  }
  var MAX_ATTR_CHARS = 300;
  function scrubText(text, secrets) {
    let t = String(text || "");
    for (const re of secrets) t = t.replace(re, "[redacted]");
    return t.replace(EMAIL_RE, "[email]").replace(PHONE_RE, "[number]");
  }
  function secretsFrom(values) {
    const out = /* @__PURE__ */ new Set();
    for (const v of values || []) {
      const s = String(v == null ? "" : v).trim();
      if (s.length >= 3) out.add(s);
    }
    return [...out].sort((a, b) => b.length - a.length).map((s) => new RegExp(`(?<![A-Za-z0-9])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`, "gi"));
  }
  function sanitize(node, secrets) {
    for (const el of node.querySelectorAll("script, style, noscript, link, meta, template")) el.remove();
    for (const el of node.querySelectorAll("svg")) el.replaceChildren();
    for (const el of node.querySelectorAll("textarea")) el.textContent = "";
    for (const el of node.querySelectorAll('[contenteditable="true"]')) el.textContent = "";
    for (const el of node.querySelectorAll('button[aria-haspopup="listbox"]')) {
      if (!/^(select one|none selected|choose one)$/i.test((el.textContent || "").trim())) el.textContent = "[chosen value]";
    }
    for (const el of node.querySelectorAll('[data-automation-id="selectedItem"]')) el.textContent = "[chosen value]";
    for (const el of [node, ...node.querySelectorAll("*")]) {
      const tag = (el.tagName || "").toLowerCase();
      const type = (el.getAttribute && (el.getAttribute("type") || "")).toLowerCase();
      for (const attr of Array.from(el.attributes || [])) {
        const name = attr.name.toLowerCase();
        if (name === "style" || name === "params" || name.startsWith("on")) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (name === "value" && !(tag === "option" || type === "radio" || type === "checkbox" || type === "submit" || type === "button")) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (name === "href" || name === "src" || name === "action" || name === "srcset") {
          el.setAttribute(attr.name, name === "srcset" ? "" : stripQuery(attr.value));
          continue;
        }
        let clean3 = scrubText(attr.value, secrets).replace(/\s+/g, " ").trim();
        if (clean3.length > MAX_ATTR_CHARS) clean3 = clean3.slice(0, MAX_ATTR_CHARS) + "\u2026";
        if (clean3 !== attr.value) el.setAttribute(attr.name, clean3);
      }
    }
    const walker = node.ownerDocument.createTreeWalker(node, 128 | 4);
    const drop = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.nodeType === 8) {
        drop.push(n);
        continue;
      }
      const collapsed = n.nodeValue.replace(/\s+/g, " ");
      if (collapsed === " ") {
        n.nodeValue = "\n";
        continue;
      }
      n.nodeValue = scrubText(collapsed, secrets);
    }
    for (const n of drop) n.remove();
  }
  function capturePageStructure(doc, profileValues) {
    const d = doc || globalThis.document;
    const secrets = secretsFrom(profileValues);
    const form = findForm(d);
    let root = form ? form.root : d.body;
    for (let i = 0; i < 2 && root.parentElement && root.parentElement !== d.body && root.parentElement !== d.documentElement; i++) {
      root = root.parentElement;
    }
    const clone = root.cloneNode(true);
    for (const el of clone.querySelectorAll("#tailorcv-sidebar, #tailorcv-launcher")) el.remove();
    sanitize(clone, secrets);
    const popups = new Set(d.querySelectorAll('[role="listbox"], [role="grid"]'));
    for (const c of d.querySelectorAll('[aria-expanded="true"][aria-controls]')) {
      const target = d.getElementById(c.getAttribute("aria-controls"));
      if (target) popups.add(target);
    }
    const lists = Array.from(popups).filter((l) => !root.contains(l) && !l.closest("#tailorcv-sidebar")).filter((l, _, all) => !all.some((o) => o !== l && o.contains(l))).map((l) => {
      const c = l.cloneNode(true);
      sanitize(c, secrets);
      return c.outerHTML;
    });
    let detected = [];
    try {
      detected = (form ? describeFields(form) : []).map((r) => ({
        label: scrubText(r.label, secrets).slice(0, 160),
        kind: r.kind,
        required: !!r.required,
        options: (r.options || []).length
      }));
    } catch (e) {
      detected = [{ error: String(e && e.message) }];
    }
    const url = stripQuery(d.location ? d.location.href : "");
    const header = [
      "<!-- TailorCV page structure",
      `  url: ${url}`,
      `  ats: ${detectAts(d.location ? d.location.href : "")}`,
      `  form found: ${form ? "yes (score " + form.score + ")" : "no"}`,
      `  captured: ${(/* @__PURE__ */ new Date()).toISOString()}`,
      `  detected fields: ${JSON.stringify(detected)}`,
      "-->"
    ].join("\n");
    let text = `${header}
${clone.outerHTML}` + (lists.length ? `
<!-- open option lists -->
${lists.join("\n")}` : "");
    if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS) + "\n<!-- truncated -->";
    return text;
  }

  // src/agent/apply.js
  var APPLY_SELECTORS = [
    ".jobs-apply-button",
    // LinkedIn (both <a> and <button> variants)
    "[data-live-test-job-apply-button]",
    ".jobs-s-apply a",
    ".jobs-s-apply button",
    "#indeedApplyButton",
    '[data-testid="indeedApplyButton"]',
    "#applyButtonLinkContainer a",
    // Indeed "Apply on company site"
    '[data-automation-id="adventureButton"]',
    // Workday
    'a[href*="/apply"]'
  ];
  var APPLY_TEXT = /^\s*(easy\s+)?apply(\s+now|\s+on\s+company\s+(site|website)|\s+for\s+this\s+(job|position|role)|\s+manually|\s+here|\s+today)?\s*$/i;
  var EASY_APPLY = /\beasy\s+apply\b/i;
  var OWN_UI2 = "#tailorcv-sidebar, #tailorcv-launcher";
  function controlName(el) {
    if (!el) return "";
    const text = (el.textContent || "").replace(/\s+/g, " ").trim();
    const aria = (el.getAttribute && (el.getAttribute("aria-label") || "")).replace(/\s+/g, " ").trim();
    const value = el.tagName === "INPUT" ? String(el.value || "").trim() : "";
    return text || aria || value || (el.getAttribute && el.getAttribute("title") || "").trim();
  }
  function unwrapRedirect(href, base2) {
    try {
      const u = new URL(href, base2 || globalThis.location.href);
      if (/\/(safety\/go|redir\/redirect|redirect)\/?$/i.test(u.pathname)) {
        const inner = u.searchParams.get("url") || u.searchParams.get("u");
        if (inner) return new URL(inner).href;
      }
      return u.href;
    } catch (_) {
      return null;
    }
  }
  function laidOut(el) {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function isEasyApplyControl(el) {
    return EASY_APPLY.test(controlName(el)) || EASY_APPLY.test(el.getAttribute("aria-label") || "");
  }
  function applyCandidates(doc, opts) {
    const d = doc || globalThis.document;
    const skipEasy = !!(opts && opts.skipEasyApply);
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    const add = (el) => {
      if (!el || seen.has(el) || el.closest && el.closest(OWN_UI2)) return;
      seen.add(el);
      if (skipEasy && isEasyApplyControl(el)) return;
      out.push(el);
    };
    APPLY_SELECTORS.forEach((sel) => {
      try {
        d.querySelectorAll(sel).forEach(add);
      } catch (_) {
      }
    });
    d.querySelectorAll('a[href], button, [role="button"]').forEach((el) => {
      if (APPLY_TEXT.test(el.textContent || "") || APPLY_TEXT.test(el.getAttribute("aria-label") || "")) add(el);
    });
    return out;
  }
  function easyApplyOnly(doc) {
    const d = doc || globalThis.document;
    const all = applyCandidates(d);
    return all.some(isEasyApplyControl) && !applyCandidates(d, { skipEasyApply: true }).length;
  }
  function findApplyTarget(doc, opts) {
    const d = doc || globalThis.document;
    const loc = d.defaultView && d.defaultView.location || globalThis.location;
    const isVisible2 = opts && opts.isVisible || laidOut;
    const candidates = applyCandidates(d, opts);
    const visible = candidates.filter(isVisible2);
    const pool = visible.length ? visible : candidates;
    for (const el of pool) {
      const a = el.tagName === "A" ? el : el.querySelector("a[href]");
      const href = a && a.getAttribute("href");
      if (!href || href.startsWith("#") || /^javascript:/i.test(href)) continue;
      const url = unwrapRedirect(href, loc.href);
      if (url && new URL(url).host !== loc.host) return { url, el };
    }
    return pool.length ? { button: pool[0], el: pool[0] } : null;
  }

  // src/agent/guard.js
  var guard_exports = {};
  __export(guard_exports, {
    DANGER_TEXT: () => DANGER_TEXT,
    FINISH_TEXT: () => FINISH_TEXT,
    NEXT_TEXT: () => NEXT_TEXT,
    SUBMIT_SELECTORS: () => SUBMIT_SELECTORS,
    SUBMIT_TEXT: () => SUBMIT_TEXT,
    isForbiddenClick: () => isForbiddenClick,
    looksFinal: () => looksFinal
  });
  var SUBMIT_TEXT = /\bsubmit\b|\bsend\s+(my\s+|your\s+|the\s+)?application\b/i;
  var FINISH_TEXT = /^\s*(finish|complete|confirm)\b|\b(finish|complete)\s+(my\s+|your\s+|the\s+)?application\b|\bconfirm\s+(and|&)\s+(apply|send)\b/i;
  var DANGER_TEXT = /\b(sign\s*out|log\s*out|delete|withdraw|remove\s+(my\s+)?(application|profile|account)|cancel\s+(my\s+|this\s+|the\s+)?application|discard)\b/i;
  var NEXT_TEXT = /^\s*(next|continue|proceed|save\s*(and|&)\s*continue|save\s*(and|&)\s*next|next\s+step|continue\s+to\s+next\s+step)\b/i;
  var SUBMIT_SELECTORS = [
    '[data-automation-id="pageFooterSubmitButton"]',
    // Workday
    '[data-automation-id="bottom-navigation-submit-button"]',
    // Workday (newer footer)
    ".apply-flow-pagination__submit-button"
    // Oracle Candidate Experience
  ];
  var OWN_UI3 = "#tailorcv-sidebar, #tailorcv-launcher";
  var EASY_APPLY_MODAL = '.jobs-easy-apply-modal, .jobs-easy-apply-content, [data-test-modal-id="easy-apply-modal"]';
  var FILLABLE = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="reset"]), select, textarea';
  function matchesAny(el, selectors) {
    for (const sel of selectors) {
      try {
        if (el.matches(sel) || el.closest(sel)) return true;
      } catch (_) {
      }
    }
    return false;
  }
  function isForbiddenClick(el) {
    if (!el || !el.closest) return "missing";
    if (el.closest(OWN_UI3)) return "own_ui";
    if (matchesAny(el, SUBMIT_SELECTORS)) return "submit";
    const name = controlName(el);
    const aria = el.getAttribute("aria-label") || "";
    const words = `${name} ${aria}`;
    if (SUBMIT_TEXT.test(words) || FINISH_TEXT.test(name)) return "submit";
    if (EASY_APPLY.test(words) || el.closest(EASY_APPLY_MODAL)) return "easy_apply";
    if (DANGER_TEXT.test(words)) return "danger";
    if (APPLY_TEXT.test(name)) {
      const form = el.closest("form");
      if (form && form.querySelectorAll(FILLABLE).length >= 3) return "form_submit";
    }
    return "";
  }
  function looksFinal(elements) {
    const list = elements || [];
    const sends = list.some((e) => e.forbidden === "submit" || e.forbidden === "form_submit");
    const moves = list.some((e) => !e.forbidden && NEXT_TEXT.test(e.text || e.aria || ""));
    return sends && !moves;
  }

  // src/agent/snapshot.js
  var MAX_ELEMENTS = 100;
  var MAX_TEXT = 3e3;
  var MAX_HEADINGS = 10;
  var OWN_UI4 = "#tailorcv-sidebar, #tailorcv-launcher, #tailorcv-changes-frame";
  var CLICKABLE = 'a[href], button, [role="button"], [role="link"], input[type="submit"], input[type="button"]';
  var SKIP_TEXT_IN = "script, style, noscript, template, svg";
  var DIALOG = 'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  var SIGN_IN = /\b(sign\s*in|log\s*in|create\s+(an\s+|your\s+)?account|sign\s*up|register)\b/i;
  var CODE_HINT = /\b(otp|one[\s-]?time|verification\s+code|security\s+code|passcode|enter\s+(the\s+)?code)\b/i;
  var FILLABLE2 = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="image"]):not([type="reset"]), select, textarea';
  var LANDMARK = 'dialog, [role="dialog"], [role="search"], aside, footer, header, nav, section, article, main';
  var MAX_FORMS = 8;
  var MAX_FORM_FIELDS = 12;
  var registry = /* @__PURE__ */ new Map();
  var formRegistry = /* @__PURE__ */ new Map();
  function clip(s, n) {
    const t = String(s || "").replace(/\s+/g, " ").trim();
    return t.length > n ? t.slice(0, n - 1) + "\u2026" : t;
  }
  function region(el) {
    if (el.closest(DIALOG)) return "dialog";
    if (el.closest('header, [role="banner"]')) return "header";
    if (el.closest('nav, [role="navigation"]')) return "nav";
    if (el.closest('footer, [role="contentinfo"]')) return "footer";
    if (el.closest('main, [role="main"], article')) return "main";
    return "";
  }
  function hrefInfo(el, loc) {
    const a = el.tagName === "A" ? el : null;
    const href = a && a.getAttribute("href");
    if (!href || href.startsWith("#") || /^javascript:/i.test(href)) return { host: "", external: false };
    const url = unwrapRedirect(href, loc.href);
    if (!url) return { host: "", external: false };
    try {
      const host = new URL(url).host;
      return { host, external: host !== loc.host, url };
    } catch (_) {
      return { host: "", external: false };
    }
  }
  function score(e) {
    let s = 0;
    if (e.apply) s += 50;
    if (NEXT_TEXT.test(e.text)) s += 40;
    if (e.region === "dialog") s += 25;
    if (e.region === "main") s += 10;
    if (e.tag === "button" || e.tag === "input") s += 5;
    if (e.region === "nav" || e.region === "footer" || e.region === "header") s -= 20;
    if (e.forbidden) s += 15;
    return s;
  }
  function visibleText(doc) {
    const body = doc.body;
    if (!body) return "";
    const view = doc.defaultView || globalThis;
    const walker = doc.createTreeWalker(body, view.NodeFilter.SHOW_TEXT);
    const seenParent = /* @__PURE__ */ new Map();
    let out = "";
    let node;
    while ((node = walker.nextNode()) && out.length < MAX_TEXT) {
      const parent = node.parentElement;
      if (!parent) continue;
      const t = node.nodeValue.replace(/\s+/g, " ").trim();
      if (!t) continue;
      let ok = seenParent.get(parent);
      if (ok === void 0) {
        ok = !parent.closest(OWN_UI4) && !parent.closest(SKIP_TEXT_IN) && isNodeVisible(parent);
        seenParent.set(parent, ok);
      }
      if (ok) out += (out ? " " : "") + t;
    }
    return out.slice(0, MAX_TEXT);
  }
  function visibleInputs(doc, sel) {
    return [...doc.querySelectorAll(sel)].filter((el) => !el.closest(OWN_UI4) && isNodeVisible(el));
  }
  function passwordEmpty(el) {
    if (el.value) return false;
    for (const sel of [":autofill", ":-webkit-autofill"]) {
      try {
        if (el.matches(sel)) return false;
      } catch (_) {
      }
    }
    return true;
  }
  var CODE_PAGE_MAX_INPUTS = 8;
  var CODE_PAGE_WORDS = 'h1, h2, h3, h4, p, label, legend, [role="heading"]';
  function hasCodeInput(doc) {
    const d = doc || globalThis.document;
    if (visibleInputs(d, 'input[autocomplete="one-time-code"]').length) return true;
    const typed = visibleInputs(d, 'input[type="text"], input[type="tel"], input[type="number"], input:not([type])');
    for (const el of typed) {
      const words = [el.name, el.id, el.getAttribute("aria-label"), el.getAttribute("placeholder")].join(" ");
      if (CODE_HINT.test(words)) return true;
    }
    if (visibleInputs(d, 'input[maxlength="1"]').length >= 4) return true;
    if (!typed.length || visibleInputs(d, 'input:not([type="hidden"]), select, textarea').length > CODE_PAGE_MAX_INPUTS) return false;
    for (const el of d.querySelectorAll(CODE_PAGE_WORDS)) {
      if (el.closest(OWN_UI4) || !isNodeVisible(el)) continue;
      if (CODE_HINT.test(el.textContent || "")) return true;
    }
    return false;
  }
  function fieldLabel(el) {
    const d = el.ownerDocument;
    const aria = el.getAttribute("aria-label");
    if (aria && aria.trim()) return aria;
    const by = el.getAttribute("aria-labelledby");
    if (by) {
      const t = by.split(/\s+/).map((id) => d.getElementById(id)).filter(Boolean).map((n) => n.textContent).join(" ");
      if (t.trim()) return t;
    }
    const own = el.labels && el.labels[0];
    if (own && own.textContent.trim()) return own.textContent;
    const wrap = el.closest("label");
    if (wrap && wrap.textContent.trim()) return wrap.textContent;
    return el.getAttribute("placeholder") || el.getAttribute("name") || el.id || "";
  }
  function fieldType(el) {
    const tag = el.tagName.toLowerCase();
    if (tag !== "input") return tag;
    return (el.getAttribute("type") || "text").toLowerCase();
  }
  function fieldFilled(el) {
    const type = fieldType(el);
    if (type === "checkbox") return !!el.checked;
    if (type === "radio") {
      if (!el.name) return !!el.checked;
      const root = el.form || el.ownerDocument;
      return [...root.querySelectorAll('input[type="radio"]')].some((r) => r.name === el.name && r.checked);
    }
    if (type === "file") return !!(el.files && el.files.length);
    return !!String(el.value || "").trim();
  }
  function fieldRequired(el) {
    return !!(el.required || el.getAttribute("aria-required") === "true");
  }
  var HEADING = 'h1, h2, h3, h4, h5, [role="heading"], legend';
  function formHeading(container) {
    const d = container.ownerDocument;
    const aria = container.getAttribute && container.getAttribute("aria-label");
    if (aria && aria.trim()) return aria;
    const by = container.getAttribute && container.getAttribute("aria-labelledby");
    if (by) {
      const t = by.split(/\s+/).map((id) => d.getElementById(id)).filter(Boolean).map((n) => n.textContent).join(" ");
      if (t.trim()) return t;
    }
    const inside = container.querySelector(HEADING);
    if (inside && inside.textContent.trim()) return inside.textContent;
    let node = container;
    for (let up = 0; up < 3 && node && node !== d.body; up++) {
      let prev = node.previousElementSibling;
      for (let i = 0; i < 3 && prev; i++, prev = prev.previousElementSibling) {
        const h = prev.matches(HEADING) ? prev : prev.querySelector(HEADING);
        if (h && h.textContent.trim()) return h.textContent;
      }
      node = node.parentElement;
    }
    return "";
  }
  function formText(container) {
    const view = container.ownerDocument.defaultView || globalThis;
    const walker = container.ownerDocument.createTreeWalker(container, view.NodeFilter.SHOW_TEXT);
    let out = "";
    let node;
    while ((node = walker.nextNode()) && out.length < 400) {
      const parent = node.parentElement;
      if (!parent || parent.closest("select, option, script, style, noscript, template, svg")) continue;
      const t = node.nodeValue.replace(/\s+/g, " ").trim();
      if (t && isNodeVisible(parent)) out += (out ? " " : "") + t;
    }
    return out;
  }
  function tightest(fields) {
    let node = fields[0];
    for (const f of fields.slice(1)) {
      while (node && !node.contains(f)) node = node.parentElement;
    }
    if (node && fields.length === 1 && node === fields[0]) node = node.parentElement;
    return node || fields[0].ownerDocument.body;
  }
  function regionRank(r) {
    return r === "dialog" ? 0 : r === "main" ? 1 : r === "" ? 2 : 3;
  }
  function describeForms(d, rows, pipelineRoot) {
    const groups = /* @__PURE__ */ new Map();
    for (const el of d.querySelectorAll(FILLABLE2)) {
      if (el.closest(OWN_UI4) || !isVisible(el)) continue;
      const container = el.closest("form") || (pipelineRoot && pipelineRoot.contains && pipelineRoot.contains(el) ? pipelineRoot : null) || el.closest(LANDMARK) || d.body;
      if (!groups.has(container)) groups.set(container, []);
      groups.get(container).push(el);
    }
    const isPipeline = (c) => !!pipelineRoot && (c === pipelineRoot || c.contains(pipelineRoot) || pipelineRoot.contains(c));
    const list = [...groups.entries()].map(([found, fields]) => {
      const container = found === d.body ? tightest(fields) : found;
      return { container, fields, region: region(container), pipeline: isPipeline(container) };
    });
    list.sort((a, b) => b.pipeline - a.pipeline || regionRank(a.region) - regionRank(b.region) || b.fields.length - a.fields.length);
    return list.slice(0, MAX_FORMS).map((g, i) => {
      const id = `f${i + 1}`;
      formRegistry.set(id, g.container);
      const has = (sel) => {
        try {
          return !!g.container.querySelector(sel);
        } catch (_) {
          return false;
        }
      };
      const buttons = [];
      for (const r of rows) {
        if (g.container.contains(r.el)) {
          r.form = r.form || id;
          if (buttons.length < 6) buttons.push(r);
        }
      }
      return {
        id,
        region: g.region,
        heading: clip(formHeading(g.container), 120),
        text: clip(formText(g.container), 300),
        fields: g.fields.slice(0, MAX_FORM_FIELDS).map((el) => ({
          label: clip(fieldLabel(el), 60),
          type: fieldType(el),
          required: fieldRequired(el),
          filled: fieldFilled(el)
        })),
        fieldCount: g.fields.length,
        // Over every field, not just the ones listed: whether anything required is left.
        requiredEmpty: g.fields.filter((el) => fieldRequired(el) && !fieldFilled(el)).length,
        buttons,
        hasFile: has('input[type="file"]'),
        hasEmail: g.fields.some((el) => /email/i.test(`${el.type} ${el.name} ${el.getAttribute("autocomplete") || ""}`)),
        hasPassword: has('input[type="password"]'),
        // The person types passwords: a click that sends this form waits for one.
        passwordEmpty: [...g.container.querySelectorAll('input[type="password"]')].some((el) => isNodeVisible(el) && passwordEmpty(el)),
        pipeline: g.pipeline
      };
    });
  }
  function snapshot(doc, opts) {
    const d = doc || globalThis.document;
    const loc = d.defaultView && d.defaultView.location || globalThis.location;
    registry = /* @__PURE__ */ new Map();
    formRegistry = /* @__PURE__ */ new Map();
    const rows = [];
    const seen = /* @__PURE__ */ new Set();
    for (const el of d.querySelectorAll(CLICKABLE)) {
      if (seen.has(el) || el.closest(OWN_UI4)) continue;
      seen.add(el);
      if (!isNodeVisible(el)) continue;
      const text = clip(controlName(el), 80);
      const aria = clip(el.getAttribute("aria-label") || "", 80);
      if (!text && !aria) continue;
      const link = hrefInfo(el, loc);
      const e = {
        el,
        tag: el.tagName.toLowerCase(),
        text,
        aria: aria && aria !== text ? aria : "",
        hrefHost: link.host,
        external: link.external,
        inForm: !!el.closest("form"),
        inModal: !!el.closest(DIALOG),
        region: region(el),
        disabled: !!(el.disabled || el.getAttribute("aria-disabled") === "true"),
        forbidden: isForbiddenClick(el),
        apply: APPLY_TEXT.test(text) && !EASY_APPLY.test(text)
      };
      rows.push(e);
    }
    rows.sort((a, b) => score(b) - score(a));
    const kept = rows.slice(0, MAX_ELEMENTS);
    kept.forEach((e, i) => {
      e.id = `e${i + 1}`;
      e.form = "";
      registry.set(e.id, e.el);
    });
    const forms = describeForms(d, kept, opts && opts.pipelineRoot);
    for (const f of forms) f.buttons = f.buttons.map((r) => r.id);
    const elements = kept.map((e) => {
      const { el, id, ...plain } = e;
      return Object.assign({ id }, plain);
    });
    const headings = [];
    for (const h of d.querySelectorAll('h1, h2, h3, [role="heading"]')) {
      if (h.closest(OWN_UI4) || !isNodeVisible(h)) continue;
      const t = clip(h.textContent, 100);
      if (t && !headings.includes(t)) headings.push(t);
      if (headings.length >= MAX_HEADINGS) break;
    }
    const busy = pageBusy(d, elements, forms);
    const password = visibleInputs(d, 'input[type="password"]').length > 0;
    const headingWords = headings.join(" ");
    const flags = {
      password,
      codeInput: hasCodeInput(d),
      signIn: password || SIGN_IN.test(headingWords),
      easyApplyOnly: /(^|\.)linkedin\.com$/i.test(loc.hostname) && easyApplyOnly(d),
      looksFinal: looksFinal(elements)
    };
    return {
      url: loc.href,
      title: clip(d.title, 200),
      headings,
      text: visibleText(d),
      elements,
      forms,
      flags,
      busy
    };
  }
  var LOADING = '[aria-busy="true"], [role="progressbar"]:not([aria-valuenow]), [class*="spinner" i], [class*="loader" i], [class*="loading" i]';
  function pageBusy(d, elements, forms) {
    for (const el of d.querySelectorAll(LOADING)) {
      if (el.closest(OWN_UI4) || el.closest('header, nav, footer, [role="banner"], [role="navigation"], [role="contentinfo"]')) continue;
      if (isNodeVisible(el)) return "loading";
    }
    const next = elements.find((e) => e.disabled && NEXT_TEXT.test(e.text || ""));
    if (!next) return "";
    const own = forms.find((f) => f.id === next.form);
    const scope = own ? [own] : forms.filter((f) => f.region === "main" || f.region === "");
    if (!scope.length || !scope.every((f) => f.requiredEmpty === 0)) return "";
    return scope.some((f) => f.fields.some((x) => x.filled)) ? "next_disabled" : "";
  }
  function formRoot(id) {
    const el = formRegistry.get(String(id));
    return el && el.isConnected ? el : null;
  }
  function resolve(id) {
    const el = registry.get(String(id));
    return el && el.isConnected ? el : null;
  }

  // src/agent/policy.js
  var MAX_STEPS = 30;
  var MAX_RUN_MS = 20 * 60 * 1e3;
  var MSG = {
    done: "Reached the review page. Check everything, then click Submit yourself.",
    easyApply: "This job uses LinkedIn Easy Apply. The agent only handles applications on the company\u2019s own site \u2014 fill this one on LinkedIn.",
    typePassword: "Type a password for your new account (in both boxes if asked), then press Continue \u2014 the agent creates the account.",
    signIn: "Sign in on this page, then press Continue.",
    signInOrCreate: "Sign in here if you already have an account. No account yet? Press Continue and I\u2019ll create one.",
    code: "Enter the verification code you were sent, then press Continue.",
    steps: `Stopped after ${MAX_STEPS} steps \u2014 check where the application is, then press Continue.`,
    time: "This application has been running for 20 minutes \u2014 check where it is, then press Continue.",
    stuck: "The page didn\u2019t change after the last clicks. Move it on by hand, then press Continue.",
    repeat: "The agent was about to repeat a click that didn\u2019t help. Move the page on by hand, then press Continue.",
    unsure: "The agent wasn\u2019t sure what to do on this page. Move it on by hand, then press Continue.",
    noForm: "The agent expected a form here and found none. Move the page on by hand, then press Continue.",
    notFilled: "This page would send an application, but the agent hasn\u2019t filled one yet. Check the page, then press Continue.",
    notApplication: "The agent wasn\u2019t sure which form on this page is the application. Fill it by hand, then press Continue.",
    loading: "This page is still loading. The agent will carry on when it appears \u2014 or press Continue."
  };
  function urlNoHash(url) {
    return String(url || "").split("#")[0];
  }
  function hash(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = (h << 5) + h + s.charCodeAt(i) | 0;
    return (h >>> 0).toString(36);
  }
  function fingerprint(snap) {
    const els = (snap && snap.elements || []).slice(0, 15).map((e) => e.text || e.aria).join("/");
    return hash(`${urlNoHash(snap && snap.url)}|${snap && snap.step || ""}|${els}`);
  }
  var APPLICATION_WORDS = /\b(application|apply)\b/i;

  // src/agent/act.js
  function pressLike(el) {
    const view = el.ownerDocument && el.ownerDocument.defaultView || globalThis.window || null;
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
      try {
        el.dispatchEvent(new view.MouseEvent(type, { bubbles: true, cancelable: true, view }));
      } catch (e) {
      }
    }
    el.click();
  }
  function finishAllowedHere(el, finishForm) {
    if (!finishForm) return false;
    const root = formRoot(finishForm);
    if (!root || !root.contains(el)) return false;
    for (const sel of SUBMIT_SELECTORS) {
      try {
        if (el.matches(sel) || el.closest(sel)) return false;
      } catch (_) {
      }
    }
    if (APPLICATION_WORDS.test(`${controlName(el)} ${el.getAttribute("aria-label") || ""}`)) return false;
    const doc = el.ownerDocument || globalThis.document;
    const loc = doc.defaultView && doc.defaultView.location || globalThis.location;
    return detectAts(loc.href) === "generic";
  }
  function click(id, opts) {
    const el = resolve(id);
    if (!el) return { ok: false, error: "stale" };
    const label = controlName(el).slice(0, 80);
    const refused = isForbiddenClick(el);
    if (refused && !(refused === "submit" && finishAllowedHere(el, opts && opts.finishForm))) {
      return { ok: false, refused, label };
    }
    if (el.disabled || el.getAttribute("aria-disabled") === "true") return { ok: false, error: "disabled", label };
    const doc = el.ownerDocument || globalThis.document;
    const loc = doc.defaultView && doc.defaultView.location || globalThis.location;
    const a = el.tagName === "A" ? el : null;
    const raw = a && a.getAttribute("href");
    if (raw && !raw.startsWith("#") && !/^javascript:/i.test(raw)) {
      const url = unwrapRedirect(raw, loc.href);
      try {
        if (url && new URL(url).host !== loc.host && /^https?:$/i.test(new URL(url).protocol)) {
          return { ok: true, label, href: url };
        }
      } catch (_) {
      }
    }
    try {
      el.scrollIntoView({ block: "center" });
    } catch (e) {
    }
    if (opts && opts.oracle) press(el);
    else pressLike(el);
    return { ok: true, label };
  }

  // src/autofill.js
  var isTopFrame = globalThis.window === globalThis.window.parent;
  function serializeDecision(d, index) {
    return {
      index,
      key: d.key,
      label: d.label,
      kind: d.kind,
      required: d.required,
      sensitive: d.sensitive,
      slot: d.slot,
      action: d.action,
      value: d.value,
      source: d.source,
      confidence: d.confidence,
      reason: d.reason,
      byForm: !!d.byForm,
      outcome: d.outcome,
      shown: d.shown,
      options: (d.options || []).map((o) => typeof o === "string" ? o : o.label).filter(Boolean),
      savedFrom: d.savedFrom || null,
      setAside: d.setAside || null,
      forgotten: !!d.forgotten
    };
  }
  var lastRunDecisions = [];
  async function handleFrameMessage(msg) {
    switch (msg && msg.type) {
      case "AF_FRAME_CAPTURE":
        return { text: capturePageStructure(globalThis.document, msg.profileValues) };
      case "AF_PING": {
        const form = isApplicationPage();
        return form ? {
          found: true,
          fieldCount: (form.fields || []).length,
          url: globalThis.location.href,
          ats: form.ats
        } : { found: false };
      }
      // The agent's Stop, for a fill running in this frame (AF_FRAME_APPLY).
      case "AF_FRAME_STOP":
        requestStop();
        return { ok: true };
      case "AF_FRAME_APPLY": {
        const result = await runAutofill(msg.ctx, null);
        lastRunDecisions = result.decisions || [];
        return {
          error: result.error,
          counts: result.counts,
          page: result.page,
          ats: result.ats,
          opaqueHosts: result.opaqueHosts,
          serverError: result.serverError,
          timing: result.timing,
          resumeUsed: result.resumeUsed,
          resumeFallback: result.resumeFallback,
          decisions: lastRunDecisions.map(serializeDecision),
          // Read here, where the fields are: the copies above have no element,
          // so the top frame's pageBlockers saw none and the agent called an
          // embedded form with an empty required question filled (Databricks,
          // Dec 2026). After the resume pass, which the run itself makes.
          blockers: pageBlockers(lastRunDecisions).map((b) => ({
            label: b.label,
            reason: b.reason,
            index: lastRunDecisions.indexOf(b.decision)
          })),
          learnable: learnableAnswers(lastRunDecisions).map((l) => ({
            key: l.key,
            question: l.question,
            answer: l.answer
          }))
        };
      }
      case "AF_FRAME_ANSWER": {
        const d = lastRunDecisions[msg.index];
        if (!d) return { error: "stale_index" };
        const res = await answerField(d, msg.value, msg.remember);
        return {
          ok: res.ok,
          outcome: res.outcome,
          shown: res.shown,
          decision: serializeDecision(d, msg.index)
        };
      }
      case "AF_FRAME_FORGET": {
        const d = lastRunDecisions[msg.index];
        if (!d) return { error: "stale_index" };
        const res = await forgetSaved(d);
        return Object.assign({}, res, { decision: serializeDecision(d, msg.index) });
      }
      case "AF_FRAME_JUMP": {
        const d = lastRunDecisions[msg.index];
        if (!d) return { error: "stale_index" };
        jumpTo(d);
        return { ok: true };
      }
      case "AF_FRAME_REMEMBER":
        return await rememberAnswers(msg.items);
      case "AF_FRAME_CLEAR":
        clearHighlights();
        return { ok: true };
      default:
        return null;
    }
  }
  if (!globalThis.__tcvAutofill) {
    globalThis.__tcvAutofill = {
      // Detection — cheap enough for content.js to call on every render.
      isApplicationPage,
      findForm,
      detectAts,
      isNodeVisible,
      looksLikeApplyUrl,
      diagnose,
      isTopFrame,
      serializeDecision,
      // The run.
      runAutofill,
      resumeIfContinuing,
      nextPage,
      clearState,
      getState,
      answerField,
      rememberAnswers,
      forgetSaved,
      learnableAnswers,
      watchUserEdits,
      stopWatchingUserEdits,
      pageBlockers,
      pageRecord,
      waitForQuiet,
      forceAnswers,
      requestStop,
      press,
      // Inspection, for the panel and for debugging a page by hand.
      capturePageStructure,
      describeFields,
      decide,
      summarize,
      fieldsForServer,
      reprobe,
      // The panel.
      ui: ui_exports,
      ACTIONS: { ASK, FILL, SUGGEST, PROFILE, DOCUMENT, SKIP },
      // Exposed so a page can be diagnosed from the console without a rebuild —
      // the same reasoning as content.js's logDiagnostics(): a real page's own
      // shape is worth more than any amount of guessing from outside the browser.
      match: match_exports,
      selfTest,
      handleFrameMessage,
      // The apply agent's page side: what it sees, its one click (guarded), and
      // the posting's Apply finder shared with the manual Start button.
      agent: {
        snapshot,
        formRoot,
        hasCodeInput,
        useFormRoot,
        click,
        guard: guard_exports,
        findApplyTarget,
        easyApplyOnly,
        controlName,
        fingerprint
      }
    };
  }
  async function selfTest() {
    const ctx = globalThis.__tcvFixtureCtx;
    if (!ctx) {
      console.warn("[TailorCV] selfTest() needs window.__tcvFixtureCtx \u2014 see test/fixtures/pages");
      return null;
    }
    const plan = globalThis.__tcvFixturePlan || { answers: {} };
    const bytes = globalThis.__tcvFixtureResume || "JVBERi0xLjQKJcOkw7zDtsOfCjIgMCBvYmoKPDwvTGVuZ3RoIDM+PnN0cmVhbQpCVAplbmRzdHJlYW0=";
    const realSend = globalThis.chrome && globalThis.chrome.runtime && globalThis.chrome.runtime.sendMessage;
    const stub = (msg, cb) => {
      const reply = {
        AF_PLAN: { data: plan },
        AF_GET_RESUME_FILE: { data: {
          base64: bytes,
          filename: "fixture.pdf",
          mime: "application/pdf"
        } },
        AF_SAVE_ANSWERS: { data: { saved: 0 } },
        AF_FORGET_ANSWER: { data: { ok: true, forgotten: false } }
      }[msg.type] || { data: null };
      cb(reply);
    };
    if (!globalThis.chrome) globalThis.chrome = { runtime: {} };
    if (!globalThis.chrome.runtime) globalThis.chrome.runtime = {};
    globalThis.chrome.runtime.sendMessage = stub;
    try {
      await clearState();
      const result = await runAutofill(ctx, (p) => console.log("[TailorCV]", p.phase, p.detail || ""));
      const expected = globalThis.__tcvFixtureExpect || {};
      const rows = (result.decisions || []).map((d) => ({
        field: d.label,
        action: d.action,
        expected: expected[d.key] || expected[d.label] || "(unspecified)",
        match: !expected[d.key] && !expected[d.label] ? "\u2014" : (expected[d.key] || expected[d.label]) === d.action ? "OK" : "MISMATCH",
        value: String(d.value || "").slice(0, 50),
        verified: d.outcome || "",
        why: d.reason || ""
      }));
      console.table(rows);
      const bad = rows.filter((r) => r.match === "MISMATCH");
      const unverified = rows.filter((r) => r.value && r.verified && r.verified !== "ok");
      console.log(`[TailorCV] ${rows.length} fields \xB7 ${bad.length} mismatched \xB7 ${unverified.length} written but not verified`);
      if (bad.length) console.warn("[TailorCV] mismatches:", bad);
      if (unverified.length) console.warn("[TailorCV] unverified:", unverified);
      highlight(result.decisions || []);
      return { result, rows, mismatches: bad, unverified };
    } finally {
      if (realSend) globalThis.chrome.runtime.sendMessage = realSend;
    }
  }
  if (!isTopFrame && globalThis.chrome && globalThis.chrome.runtime && !globalThis.__tcvFrameListening) {
    let logFrameDiagnostics = function() {
      if (!looksLikeApplyUrl(globalThis.location.href)) return;
      try {
        const report = diagnose();
        console.groupCollapsed(
          "%c[TailorCV] autofill could not find a form in this frame \u2014 diagnostics",
          "color:#7c3aed;font-weight:700"
        );
        console.log("frame:", globalThis.location.href);
        console.log(report.summary);
        if (report.roots.length) console.table(report.roots);
        if (report.fields.length) console.table(report.fields);
        if (report.uncovered.length) console.table(report.uncovered);
        console.groupEnd();
      } catch (e) {
        console.warn("[TailorCV] frame diagnostics failed \u2014", e && e.message);
      }
    };
    globalThis.__tcvFrameListening = true;
    globalThis.chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || !String(msg.type || "").startsWith("AF_")) return void 0;
      handleFrameMessage(msg).then((res) => sendResponse(res || {}));
      return true;
    });
    const announce = () => {
      let form = null;
      try {
        form = isApplicationPage();
      } catch (e) {
        form = null;
      }
      if (!form) return false;
      try {
        globalThis.chrome.runtime.sendMessage({
          type: "AF_FRAME_ANNOUNCE",
          fieldCount: (form.fields || []).length,
          url: globalThis.location.href,
          ats: form.ats
        });
      } catch (e) {
      }
      return true;
    };
    setTimeout(() => {
      if (announce()) return;
      setTimeout(() => {
        if (!announce()) logFrameDiagnostics();
      }, 2500);
    }, 800);
  }
})();
