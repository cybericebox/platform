"use client";

import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useId, useRef, useState } from "react";

import {
  convertTypedToken,
  htmlToRawSingleLine,
  insertVariablePill,
  rawToHtml,
  unknownVariableHint,
  type VariableDef,
} from "./variableUtils";
import { cn } from "@/utils/cn";
import { Braces, ChevronDown } from "lucide-react";
import { HoverTooltip } from "@/components/ui/hover-tooltip";
import { VariablePickerMenu } from "./VariablePickerMenu";
import { historyDirection, placeCaretAtEnd, TemplateFieldHistory } from "./templateFieldHistory";

interface Props {
  value: string;
  onChange: (v: string) => void;
  variables?: VariableDef[];
  placeholder?: string;
  className?: string;
  error?: string;
  /** When true, emits/parses {{.Name}} (Go text/template dotted form).
   *  When false (default), emits/parses {{Name}} (bare form). */
  dotted?: boolean;
}

export function VariableRichText({
  value,
  onChange,
  variables = [],
  placeholder,
  className,
  error,
  dotted = false,
}: Props) {
  const t = useT()
  const errorId = useId();
  const divRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  // Track the last raw value we emitted so we avoid re-syncing innerHTML on
  // our own changes (which would clobber the caret position).
  const lastRawRef = useRef<string>("");
  const lastVariableNamesRef = useRef<string>("");
  const historyRef = useRef(new TemplateFieldHistory(value));

  const [showDropdown, setShowDropdown] = useState(false);
  const [filter, setFilter] = useState("");
  // Save selection before a dropdown click steals focus
  const savedRangeRef = useRef<Range | null>(null);

  // Sync external value → innerHTML (skips when value came from our own onChange)
  useEffect(() => {
    if (!divRef.current) return;
    const varNames = variables.map((v) => v.name);
    const variableNames = varNames.join("\u0000");
    if (value === lastRawRef.current && variableNames === lastVariableNamesRef.current) return;
    const html = rawToHtml(value, varNames, { dotted });
    divRef.current.innerHTML = html;
    if (value !== lastRawRef.current) historyRef.current.reset(value);
    lastRawRef.current = value;
    lastVariableNamesRef.current = variableNames;
  }, [value, variables, dotted]);

  // Close dropdown on outside click
  useEffect(() => {
    if (!showDropdown) return;
    const handle = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [showDropdown]);

  const handleInput = (e: React.FormEvent<HTMLDivElement>) => {
    // A token typed out by hand ({{name}}) becomes a pill at once — valid or
    // flagged as unknown — instead of staying plain text.
    convertTypedToken(variables.map((variable) => variable.name));
    const raw = htmlToRawSingleLine(e.currentTarget.innerHTML, { dotted });
    historyRef.current.record(raw);
    lastRawRef.current = raw;
    onChange(raw);

    // Detect {{ trigger for autocomplete
    const sel = window.getSelection();
    if (!sel || !sel.anchorNode) {
      setShowDropdown(false);
      return;
    }
    const text = sel.anchorNode.textContent ?? "";
    const before = text.slice(0, sel.anchorOffset);
    const match = before.match(/\{\{(\w*)$/);
    if (match) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
      setFilter(match[1]);
      setShowDropdown(true);
    } else {
      setShowDropdown(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const direction = historyDirection(e);
    if (direction && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const previous = historyRef.current[direction]();
      if (previous !== null && divRef.current) {
        divRef.current.innerHTML = rawToHtml(previous, variables.map((variable) => variable.name), { dotted });
        lastRawRef.current = previous;
        savedRangeRef.current = placeCaretAtEnd(divRef.current);
        onChange(previous);
      }
      setShowDropdown(false);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      return;
    }
    if (e.key === "Escape") {
      setShowDropdown(false);
    }
  };

  // Return focus to the field after the picker (which owns focus) closes,
  // keeping the caret at `range` when it lies inside the field.
  const restoreFocus = useCallback((range: Range | null) => {
    const div = divRef.current;
    if (!div) return;
    const caret = range?.cloneRange() ?? null;
    div.focus();
    const sel = window.getSelection();
    if (caret && sel && div.contains(caret.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(caret);
      savedRangeRef.current = caret.cloneRange();
    }
  }, []);

  const handleInsert = useCallback(
    (name: string) => {
      const div = divRef.current;
      if (!div) return;

      // Restore selection lost to dropdown click
      const sel = window.getSelection();
      if (savedRangeRef.current && sel) {
        sel.removeAllRanges();
        sel.addRange(savedRangeRef.current);
      }

      if (!insertVariablePill(name)) {
        const pill = document.createElement("span");
        pill.className = "var-pill";
        pill.dataset.var = name;
        pill.contentEditable = "false";
        pill.textContent = name;
        const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
        if (range && div.contains(range.commonAncestorContainer)) {
          range.deleteContents();
          range.insertNode(pill);
          range.setStartAfter(pill);
          range.collapse(true);
          sel?.removeAllRanges();
          sel?.addRange(range);
        } else {
          div.appendChild(pill);
        }
      }
      const raw = htmlToRawSingleLine(div.innerHTML, { dotted });
      historyRef.current.record(raw);
      lastRawRef.current = raw;
      onChange(raw);
      setShowDropdown(false);
      // The picker's search input held focus; hand it back to the field.
      restoreFocus(sel?.rangeCount ? sel.getRangeAt(0) : null);
    },
    [dotted, onChange, restoreFocus]
  );

  // Pasted or edited tokens that never passed through typing get their pills on blur.
  const normalizeOnBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    const div = divRef.current;
    if (!div || variables.length === 0 || (event.relatedTarget instanceof Node && div.contains(event.relatedTarget))) return;
    const html = rawToHtml(htmlToRawSingleLine(div.innerHTML, { dotted }), variables.map((variable) => variable.name), { dotted });
    if (html !== div.innerHTML) div.innerHTML = html;
  };

  const closePicker = () => {
    setShowDropdown(false);
    restoreFocus(savedRangeRef.current);
  };

  return (
    <div className="relative" ref={containerRef}>
      <HoverTooltip text="" delegate="[data-invalid='true']" textForTarget={(target) => unknownVariableHint(target.dataset.var ?? "")} describe className="contents">
      <div
        ref={divRef}
        contentEditable
        suppressContentEditableWarning
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onBlur={normalizeOnBlur}
        onKeyUp={() => { const selection = window.getSelection(); if (selection?.rangeCount) savedRangeRef.current = selection.getRangeAt(0).cloneRange() }}
        onMouseUp={() => { const selection = window.getSelection(); if (selection?.rangeCount) savedRangeRef.current = selection.getRangeAt(0).cloneRange() }}
        data-placeholder={placeholder}
        className={cn(
          "variable-richtext min-h-8 pointer-coarse:min-h-11 px-3 py-[5px] text-sm rounded-md border border-border bg-card text-foreground",
          "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          "[&_.var-pill]:mx-0.5 [&_.var-pill]:rounded [&_.var-pill]:border [&_.var-pill]:border-transparent [&_.var-pill]:bg-[var(--ib-warn-bg)] [&_.var-pill]:px-1 [&_.var-pill]:text-[var(--ib-warn)]",
          "[&_.var-pill-invalid]:border-destructive/40 [&_.var-pill-invalid]:bg-destructive/10 [&_.var-pill-invalid]:text-destructive [&_.var-pill-invalid]:underline [&_.var-pill-invalid]:decoration-wavy dark:[&_.var-pill-invalid]:border-destructive/50 dark:[&_.var-pill-invalid]:bg-destructive/15 dark:[&_.var-pill-invalid]:text-destructive",
          "[&:empty]:before:content-[attr(data-placeholder)] [&:empty]:before:text-muted-foreground [&:empty]:before:pointer-events-none",
          variables.length > 0 && "pr-11",
          className
        )}
        role="textbox"
        aria-multiline="false"
        aria-label={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
      />
      </HoverTooltip>
      {error && <p id={errorId} role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
      {variables.length > 0 && <button type="button" aria-label={t("admin.notif.editor.insertVariable")}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => { setFilter(""); setShowDropdown((open) => !open) }}
        className="absolute right-1 top-1 inline-flex h-7 items-center gap-0.5 rounded border border-border bg-background px-1.5 text-primary hover:bg-accent"><Braces className="h-3.5 w-3.5" /><ChevronDown className="h-3 w-3" /></button>}
      {showDropdown && (
        <VariablePickerMenu
          variables={variables}
          initialQuery={filter}
          onSelect={handleInsert}
          onClose={closePicker}
          className="absolute left-0 top-full mt-1"
        />
      )}
    </div>
  );
}

export default VariableRichText;
