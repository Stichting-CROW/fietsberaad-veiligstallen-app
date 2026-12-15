import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  DOC_HELP_SPECS,
  DOCS_HELP_MAX_USER_CHARS,
  HELP_PROVIDERS,
  docHelpSpec,
  isHelpProvider,
  type DocSpecId,
  type HelpProvider,
} from "~/lib/docs-help/options";
import { docsHelpPrompt } from "~/lib/docs-help/prompt";

type ApiHelpDialogProps = {
  specIds: DocSpecId[];
  onClose: () => void;
};

type CopyResult = {
  prompt: string;
  copied: boolean;
  opened: boolean;
  chatLabel: string;
  url: string;
};

function copyText(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.focus();
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

const ApiHelpDialog: React.FC<ApiHelpDialogProps> = ({ specIds, onClose }) => {
  const titleId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const [specId, setSpecId] = useState<DocSpecId>(specIds[0] ?? "fms-api-v4");
  const [provider, setProvider] = useState<HelpProvider>("openai");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CopyResult | null>(null);
  const selectedSpec = docHelpSpec(specId);
  const chat = HELP_PROVIDERS.find((item) => item.id === provider) ?? HELP_PROVIDERS[0];

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (!result || result.copied) return;
    promptRef.current?.focus();
    promptRef.current?.select();
  }, [result]);

  const copyAndOpen = async () => {
    const question = draft.trim();
    if (!question || !chat) return;
    if (question.length > DOCS_HELP_MAX_USER_CHARS) {
      setError(`Een vraag mag hoogstens ${DOCS_HELP_MAX_USER_CHARS} tekens zijn.`);
      return;
    }
    const prompt = docsHelpPrompt(question, specId);
    const popup = window.open(chat.url, "_blank");
    if (popup) popup.opener = null;
    let copied = copyText(prompt);
    if (!copied) {
      try {
        await navigator.clipboard.writeText(prompt);
        copied = true;
      } catch {
        copied = false;
      }
    }
    setError(null);
    setResult({ prompt, copied, opened: Boolean(popup), chatLabel: chat.chatLabel, url: chat.url });
  };

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[min(40rem,90vh)] w-full max-w-xl flex-col overflow-y-auto rounded-lg bg-white shadow-lg"
      >
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 id={titleId} className="text-base font-semibold text-gray-900">
            Help mij
          </h2>
          <button type="button" onClick={onClose} className="text-sm text-blue-700 hover:underline">
            Sluiten
          </button>
        </div>
        <form
          className="space-y-3 px-4 py-3 text-sm"
          onSubmit={(event) => {
            event.preventDefault();
            void copyAndOpen();
          }}
        >
          <p className="text-gray-600">
            De prompt wordt gekopieerd en de chat van de aanbieder opent in een nieuw tabblad. Plak de
            prompt daar. Dit project betaalt niets; je gebruikt je eigen account.
          </p>
          <label className="block">
            <span className="mb-1 block text-gray-700">Aanbieder</span>
            <select
              value={provider}
              onChange={(event) => {
                if (isHelpProvider(event.target.value)) setProvider(event.target.value);
              }}
              className="w-full rounded border border-gray-300 px-2 py-1.5"
            >
              {HELP_PROVIDERS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label} ({item.chatLabel})
                </option>
              ))}
            </select>
          </label>
          {specIds.length > 1 ? (
            <label className="block">
              <span className="mb-1 block text-gray-700">API</span>
              <select
                value={specId}
                onChange={(event) => {
                  const next = DOC_HELP_SPECS.find((spec) => spec.id === event.target.value);
                  if (!next || !specIds.includes(next.id)) return;
                  setSpecId(next.id);
                  setResult(null);
                }}
                className="w-full rounded border border-gray-300 px-2 py-1.5"
              >
                {DOC_HELP_SPECS.filter((spec) => specIds.includes(spec.id)).map((spec) => (
                  <option key={spec.id} value={spec.id}>
                    {spec.label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="text-gray-700">API: {selectedSpec.label}</p>
          )}
          <label className="block">
            <span className="mb-1 block text-gray-700">Vraag</span>
            <textarea
              ref={inputRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={DOCS_HELP_MAX_USER_CHARS}
              rows={4}
              placeholder="Bijvoorbeeld: hoe haal ik de bezetting van één stalling op?"
              aria-label="Je vraag over de API"
              className="w-full rounded border border-gray-300 px-3 py-2 text-sm"
            />
          </label>
          {error && <p className="text-sm text-red-700">{error}</p>}
          {result && (
            <div className="space-y-2">
              <p className="text-gray-700">
                {result.copied
                  ? `De prompt staat op het klembord. Plak hem in ${result.chatLabel} (Ctrl+V).`
                  : "Kopiëren lukte niet. Selecteer de prompt hieronder en kopieer hem zelf."}{" "}
                {result.opened
                  ? `${result.chatLabel} is geopend in een nieuw tabblad.`
                  : `Gebruik de link als ${result.chatLabel} niet in een nieuw tabblad opende.`}
              </p>
              <textarea
                ref={promptRef}
                readOnly
                value={result.prompt}
                rows={8}
                aria-label="Gekopieerde prompt"
                className="w-full rounded border border-gray-300 bg-gray-50 px-3 py-2 font-mono text-xs"
              />
              <a href={result.url} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">
                Open {result.chatLabel}
              </a>
            </div>
          )}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!draft.trim()}
              className="rounded bg-blue-700 px-3 py-1.5 text-sm text-white disabled:bg-gray-300"
            >
              Kopieer en open {chat.chatLabel}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

export default ApiHelpDialog;
