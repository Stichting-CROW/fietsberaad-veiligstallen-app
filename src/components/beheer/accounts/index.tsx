import React, { useEffect, useState } from "react";
import { FiEdit2, FiPlus, FiTrash2 } from "react-icons/fi";
import Modal from "~/components/Modal";
import { ConfirmPopover } from "~/components/ConfirmPopover";
import { LoadingSpinner } from "~/components/beheer/common/LoadingSpinner";
import { Badge } from "~/components/common/Badge";
import { Button } from "~/components/common/Button";
import { IconButton, IconButtonGroup } from "~/components/common/IconButton";
import { PageHeader } from "~/components/common/PageHeader";
import { Table } from "~/components/common/Table";

type AccountRow = { id: string; email: string | null; firstName: string | null; lastName: string | null; city: string | null; saldo: number };
type SaldoRow = AccountRow & { passes: Array<{ pasId: string; type: string | null }> };
type ProductRow = { id: number; titel: string | null; omschrijving: string | null; prijs: number; credit: number; status: string | null };
type SubscriptionRow = {
  id: number;
  email: string;
  name: string;
  start: string | null;
  end: string | null;
  price: number;
  active: boolean;
  paid: boolean;
  accountId: string | null;
  formId: number | null;
  bikeparkTypeID: string | null;
  passId: string | null;
  pass: string;
  passName: string;
  passType: string;
  passNumber: string;
  barcode: string | null;
  mollieId: string | null;
  paymentMethod: string | null;
};
type FormOption = {
  ID: number;
  naam: string | null;
  prijs: number | null;
  isActief: boolean;
  bikeparkTypeID: string | null;
};

const otherSubscriptionScreens = new Set(["buurtstalling", "fietstrommel", "fietskluizen"]);

function formLabel(form: FormOption): string {
  const price = form.prijs != null ? ` (€ ${form.prijs.toFixed(2)})` : "";
  return `${form.naam ?? form.ID}${price}`;
}

const inputClass = "rounded border px-2 py-1";
const buttonClass = "rounded border px-3 py-1";

function dateInput(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function displayDate(value: string | null): string {
  return value ? new Date(value).toLocaleDateString("nl-NL") : "";
}

async function sendJson(url: string, method: string, body: object) {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, data };
}

type Props = { mode?: "gemeente" | "producten" };

const AccountsComponent: React.FC<Props> = ({ mode = "gemeente" }) => {
  const [tab, setTab] = useState<"accounts" | "saldo" | "abonnementen">("accounts");
  const [message, setMessage] = useState("");

  if (mode === "producten") {
    return <ProductsTab message={message} onMessage={setMessage} />;
  }

  return (
    <div className="space-y-4 p-6">
      <h1 className="text-2xl font-semibold">Accounts en abonnementen</h1>
      <div className="flex gap-2">
        <button type="button" className={buttonClass} onClick={() => { setTab("accounts"); setMessage(""); }}>Accounts</button>
        <button type="button" className={buttonClass} onClick={() => { setTab("saldo"); setMessage(""); }}>Saldo</button>
        <button type="button" className={buttonClass} onClick={() => { setTab("abonnementen"); setMessage(""); }}>Abonnementen</button>
      </div>
      {message && <p role="status">{message}</p>}
      {tab === "accounts" && <AccountsTab onMessage={setMessage} />}
      {tab === "saldo" && <SaldoTab onMessage={setMessage} />}
      {tab === "abonnementen" && <SubscriptionsTab onMessage={setMessage} />}
    </div>
  );
};

const AccountsTab: React.FC<{ onMessage: (message: string) => void }> = ({ onMessage }) => {
  const [query, setQuery] = useState("");
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [selected, setSelected] = useState<AccountRow | null>(null);
  const [pasId, setPasId] = useState("");
  const [pasType, setPasType] = useState<"sleutelhanger" | "ovchip">("sleutelhanger");
  const [amount, setAmount] = useState("");

  async function loadAccounts(creditors = false) {
    const response = await fetch(`/api/protected/citizen-accounts?q=${encodeURIComponent(query)}${creditors ? "&creditors=1" : ""}`);
    const data = await response.json();
    if (!response.ok) {
      onMessage(data.error ?? "Zoeken mislukt");
      return;
    }
    setAccounts(data.data ?? []);
    onMessage("");
  }

  async function accountAction(action: string, body: object, done: string) {
    const { ok, data } = await sendJson("/api/protected/citizen-accounts", "POST", { action, ...body });
    onMessage(ok ? done : data.error ?? "Mislukt");
    return ok;
  }

  async function saveAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    await accountAction("update", {
      accountId: selected.id,
      email: String(form.get("email") ?? ""),
      firstName: String(form.get("firstName") ?? ""),
      lastName: String(form.get("lastName") ?? ""),
      city: String(form.get("city") ?? ""),
    }, "Account opgeslagen");
  }

  async function createAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = event.currentTarget;
    const form = new FormData(target);
    const ok = await accountAction("create", {
      email: String(form.get("email") ?? ""),
      firstName: String(form.get("firstName") ?? ""),
      lastName: String(form.get("lastName") ?? ""),
    }, "Account aangemaakt. De burger krijgt een mail met een link om een wachtwoord te kiezen.");
    if (ok) target.reset();
  }

  return (
    <div className="space-y-4">
      <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void loadAccounts(false); }}>
        <input className={inputClass} placeholder="Zoek e-mail of naam" value={query} onChange={(event) => setQuery(event.target.value)} />
        <button className={buttonClass} type="submit">Zoek</button>
        <button className={buttonClass} type="button" onClick={() => void loadAccounts(true)}>Crediteuren</button>
      </form>
      <ul className="space-y-1">
        {accounts.map((row) => (
          <li key={row.id}>
            <button type="button" className="underline" onClick={() => setSelected(row)}>
              {row.lastName}, {row.firstName} — {row.email} — € {row.saldo.toFixed(2)}
            </button>
          </li>
        ))}
      </ul>
      {selected && (
        <div className="grid max-w-lg gap-2" key={selected.id}>
          <form className="grid gap-2" onSubmit={(event) => void saveAccount(event)}>
            <h2 className="font-semibold">Account {selected.email}</h2>
            <input className={inputClass} name="email" defaultValue={selected.email ?? ""} aria-label="E-mail" />
            <input className={inputClass} name="firstName" defaultValue={selected.firstName ?? ""} aria-label="Voornaam" />
            <input className={inputClass} name="lastName" defaultValue={selected.lastName ?? ""} aria-label="Achternaam" />
            <input className={inputClass} name="city" defaultValue={selected.city ?? ""} aria-label="Plaats" />
            <button className="rounded bg-sky-800 px-3 py-1 text-white" type="submit">Opslaan</button>
          </form>
          <button type="button" className="text-left underline" onClick={() => void accountAction("reset", { accountId: selected.id }, "Wachtwoordlink verstuurd")}>
            Wachtwoordlink sturen
          </button>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">Pasnummer
              <input className={`${inputClass} block`} value={pasId} onChange={(event) => setPasId(event.target.value)} />
            </label>
            <select className={inputClass} value={pasType} onChange={(event) => setPasType(event.target.value === "ovchip" ? "ovchip" : "sleutelhanger")} aria-label="Pastype">
              <option value="sleutelhanger">Sleutelhanger</option>
              <option value="ovchip">OV-chipkaart</option>
            </select>
            <button type="button" className={buttonClass} onClick={() => void accountAction("pass", { accountId: selected.id, pasId, pasType }, "Pas gekoppeld")}>
              Pas koppelen
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">Restitutie (€)
              <input className={`${inputClass} block`} type="number" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} />
            </label>
            <button type="button" className={buttonClass} onClick={() => void accountAction("restitutie", { accountId: selected.id, amount: Number(amount) }, "Saldo gerestitueerd")}>
              Saldo restitueren
            </button>
          </div>
          <button
            type="button"
            className="text-left text-red-700 underline"
            onClick={() => {
              if (!window.confirm(`Account ${selected.email ?? ""} verwijderen?`)) return;
              void accountAction("delete", { accountId: selected.id }, "Account verwijderd").then((ok) => {
                if (ok) {
                  setAccounts((rows) => rows.filter((row) => row.id !== selected.id));
                  setSelected(null);
                }
              });
            }}
          >
            Account verwijderen
          </button>
        </div>
      )}
      <form className="grid max-w-lg gap-2" onSubmit={(event) => void createAccount(event)}>
        <h2 className="font-semibold">Nieuw account</h2>
        <input className={inputClass} name="email" type="email" placeholder="E-mail" required />
        <input className={inputClass} name="firstName" placeholder="Voornaam" />
        <input className={inputClass} name="lastName" placeholder="Achternaam" />
        <button className={buttonClass} type="submit">Aanmaken</button>
      </form>
    </div>
  );
};

const SaldoTab: React.FC<{ onMessage: (message: string) => void }> = ({ onMessage }) => {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<SaldoRow[] | null>(null);

  async function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const response = await fetch(`/api/protected/citizen-accounts?saldo=1&q=${encodeURIComponent(query)}`);
    const data = await response.json();
    if (!response.ok) {
      onMessage(data.error ?? "Zoeken mislukt");
      return;
    }
    setRows(data.data ?? []);
    onMessage("");
  }

  return (
    <div className="space-y-4">
      <form className="flex flex-wrap gap-2" onSubmit={(event) => void search(event)}>
        <input className={inputClass} placeholder="E-mailadres of pasnummer" value={query} onChange={(event) => setQuery(event.target.value)} />
        <button className={buttonClass} type="submit">Zoek</button>
      </form>
      {rows && rows.length === 0 && <p>Geen accounts gevonden.</p>}
      {rows && rows.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr><th className="text-left">E-mail</th><th className="text-left">Naam</th><th className="text-left">Passen</th><th className="text-right">Saldo</th></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.email}</td>
                <td>{[row.firstName, row.lastName].filter(Boolean).join(" ")}</td>
                <td>{row.passes.map((pass) => pass.pasId).join(", ")}</td>
                <td className="text-right">€ {row.saldo.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

const SubscriptionsTab: React.FC<{ onMessage: (message: string) => void }> = ({ onMessage }) => {
  const [subscriptions, setSubscriptions] = useState<SubscriptionRow[]>([]);
  const [forms, setForms] = useState<FormOption[]>([]);
  const [dialog, setDialog] = useState<SubscriptionRow | "create" | null>(null);
  const editing = dialog !== null && dialog !== "create" ? dialog : null;
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const formChoices = forms.filter((form) => {
    if (editing) return form.isActief && form.bikeparkTypeID === editing.bikeparkTypeID;
    return form.isActief && !otherSubscriptionScreens.has(form.bikeparkTypeID ?? "");
  });
  if (editing?.formId != null && !formChoices.some((form) => form.ID === editing.formId)) {
    formChoices.unshift({
      ID: editing.formId,
      naam: editing.name,
      prijs: editing.price,
      isActief: false,
      bikeparkTypeID: editing.bikeparkTypeID,
    });
  }

  async function loadSubscriptions(search = query, all = showAll) {
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (all) params.set("alle", "1");
    const response = await fetch(`/api/protected/abonnementen-records?${params.toString()}`);
    const data = await response.json();
    if (!response.ok) onMessage(data.error ?? "Laden mislukt");
    setSubscriptions(data.data ?? []);
  }

  useEffect(() => {
    void loadSubscriptions();
    void fetch("/api/protected/abonnementsvormen?subscription=1")
      .then((response) => response.json())
      .then((data: { data?: FormOption[] }) => setForms(data.data ?? []))
      .catch(() => setForms([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function createSubscription(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = event.currentTarget;
    const form = new FormData(target);
    const { ok, data } = await sendJson("/api/protected/abonnementen-records", "POST", {
      accountId: String(form.get("accountId") ?? ""),
      formId: Number(form.get("formId")),
      start: String(form.get("start") ?? ""),
      end: String(form.get("end") ?? ""),
      cost: String(form.get("cost") ?? ""),
      passNumber: String(form.get("passNumber") ?? ""),
      barcode: String(form.get("barcode") ?? ""),
      count: Number(form.get("count") || 1),
    });
    const created = Array.isArray(data.ids) ? data.ids.length : 0;
    onMessage(ok ? `${created} abonnement(en) aangemaakt` : data.error ?? "Abonnement niet opgeslagen");
    if (ok) {
      setDialog(null);
      await loadSubscriptions();
    }
  }

  async function updateSubscription(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const form = new FormData(event.currentTarget);
    const choice = String(form.get("bikepass") ?? "keep");
    const { ok, data } = await sendJson("/api/protected/abonnementen-records", "PUT", {
      id: editing.id,
      start: String(form.get("start") ?? ""),
      end: String(form.get("end") ?? ""),
      extraCost: String(form.get("extraCost") ?? ""),
      formId: Number(form.get("formId")),
      bikepass: choice === "keep" ? editing.passId ?? "" : choice,
    });
    onMessage(ok ? "Abonnement opgeslagen" : data.error ?? "Abonnement niet opgeslagen");
    if (ok) {
      setDialog(null);
      await loadSubscriptions();
    }
  }

  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void loadSubscriptions();
        }}
      >
        <input
          className={inputClass}
          placeholder="Pasnummer, naam op pas, e-mail of abonnementsnummer"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button className={buttonClass} type="submit">Zoek</button>
        <label className="flex items-center gap-1 text-sm">
          <input
            type="checkbox"
            checked={showAll}
            onChange={(event) => {
              setShowAll(event.target.checked);
              void loadSubscriptions(query, event.target.checked);
            }}
          />
          Toon alle resultaten (alleen lopende abonnementen)
        </label>
        <button className={`${buttonClass} ml-auto`} type="button" onClick={() => setDialog("create")}>
          Nieuw Abonnement
        </button>
      </form>
      <p className="text-xs text-gray-600">
        Betaalde abonnementen, nieuwste eerst{showAll ? "" : " (laatste 100)"}. Buurtstallingen en fietstrommels staan bij Buurtstallingen.
      </p>
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className="text-left">Nummer</th>
            <th className="text-left">Naam</th><th className="text-left">E-mail</th><th className="text-left">Pastype</th>
            <th className="text-left">Pas ID</th>
            <th className="text-right pr-8">Prijs</th>
            <th className="text-left pl-4">Van</th>
            <th>Tot</th>
            <th className="text-left">Mollie ID</th><th />
          </tr>
        </thead>
        <tbody>
          {subscriptions.length === 0 && (
            <tr><td colSpan={10} className="py-2 text-gray-600">Geen abonnementen gevonden.</td></tr>
          )}
          {subscriptions.map((row) => {
            const expired = row.end ? new Date(row.end).getTime() < Date.now() : false;
            return (
              <tr key={row.id} className={expired ? "text-gray-400" : ""}>
                <td className="font-mono text-xs">{row.id}</td>
                <td>{row.name}</td>
                <td>{row.email}</td>
                <td>{row.passType}</td>
                <td>
                  {row.passNumber || (row.barcode ? `barcode ${row.barcode}` : "")}
                  {row.passName ? <span className="text-gray-500"> ({row.passName})</span> : null}
                </td>
                <td className="whitespace-nowrap text-right pr-8">€ {row.price.toFixed(2)}</td>
                <td className="whitespace-nowrap pl-4">{displayDate(row.start)}</td>
                <td>{displayDate(row.end)}</td>
                <td>
                  {row.mollieId ?? ""}
                  {row.mollieId && row.paymentMethod ? <span className="text-gray-500"> ({row.paymentMethod})</span> : null}
                </td>
                <td><button type="button" className="underline" onClick={() => setDialog(row)}>Wijzig</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {dialog && (
        <Modal onClose={() => setDialog(null)} clickOutsideClosesDialog={false}>
          {editing ? (
            <form className="grid max-w-lg gap-2" key={editing.id} onSubmit={(event) => void updateSubscription(event)}>
              <h2 className="font-semibold">Abonnement {editing.id} — {editing.name} ({editing.email})</h2>
              <label className="text-sm">Abonnementsvorm
                <select className={`${inputClass} block`} name="formId" defaultValue={editing.formId ?? ""} required>
                  {formChoices.map((form) => <option key={form.ID} value={form.ID}>{formLabel(form)}</option>)}
                </select>
              </label>
              <label className="text-sm">Aanvangsdatum
                <input className={`${inputClass} block`} name="start" type="date" defaultValue={dateInput(editing.start)} required />
              </label>
              <label className="text-sm">Afloopdatum
                <input className={`${inputClass} block`} name="end" type="date" defaultValue={dateInput(editing.end)} required />
              </label>
              <label className="text-sm">Extra kosten (€, negatief voor restitutie)
                <input className={`${inputClass} block`} name="extraCost" type="number" step="0.01" />
              </label>
              <label className="text-sm">Pas
                <select className={`${inputClass} block`} name="bikepass" defaultValue="keep">
                  <option value="keep">{editing.pass ? `Huidige pas houden (${editing.pass})` : "Geen pas"}</option>
                  <option value="">Pas ontkoppelen</option>
                  <option value="new_temp_pass">Nieuwe tijdelijke pas</option>
                </select>
              </label>
              <div className="flex gap-2">
                <button className="rounded bg-sky-800 px-3 py-1 text-white" type="submit">Opslaan</button>
                <button className={buttonClass} type="button" onClick={() => setDialog(null)}>Annuleren</button>
              </div>
            </form>
          ) : (
            <form className="grid max-w-lg gap-2" onSubmit={(event) => void createSubscription(event)}>
              <h2 className="font-semibold">Nieuw abonnement</h2>
              <label className="text-sm">Abonnementsvorm
                <select className={`${inputClass} block`} name="formId" required>
                  {formChoices.map((form) => <option key={form.ID} value={form.ID}>{formLabel(form)}</option>)}
                </select>
              </label>
              <label className="text-sm">Account-id (leeg met pasnummer: systeemaccount op de pas)
                <input className={`${inputClass} block`} name="accountId" />
              </label>
              <label className="text-sm">Aanvangsdatum
                <input className={`${inputClass} block`} name="start" type="date" required />
              </label>
              <label className="text-sm">Afloopdatum
                <input className={`${inputClass} block`} name="end" type="date" required />
              </label>
              <label className="text-sm">Kosten (€, leeg: prijs van de abonnementsvorm)
                <input className={`${inputClass} block`} name="cost" type="number" step="0.01" />
              </label>
              <label className="text-sm">Pasnummer (eerste van de reeks)
                <input className={`${inputClass} block`} name="passNumber" />
              </label>
              <label className="text-sm">Barcode (zonder pasnummer, max. 12 tekens)
                <input className={`${inputClass} block`} name="barcode" maxLength={12} />
              </label>
              <label className="text-sm">Aantal (max. 10)
                <input className={`${inputClass} block`} name="count" type="number" min={1} max={10} defaultValue={1} />
              </label>
              <div className="flex gap-2">
                <button className={buttonClass} type="submit">Aanmaken</button>
                <button className={buttonClass} type="button" onClick={() => setDialog(null)}>Annuleren</button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </div>
  );
};

function formatEuro(value: number): string {
  return `€ ${value.toFixed(2).replace(".", ",")}`;
}

const ProductsTab: React.FC<{ message: string; onMessage: (message: string) => void }> = ({ message, onMessage }) => {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [formMode, setFormMode] = useState<ProductRow | "new" | null>(null);
  const [loading, setLoading] = useState(true);
  const [sortColumn, setSortColumn] = useState("Titel");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [deleteAnchorEl, setDeleteAnchorEl] = useState<HTMLElement | null>(null);
  const [productToDelete, setProductToDelete] = useState<ProductRow | null>(null);

  const editing = formMode && formMode !== "new" ? formMode : null;

  async function loadProducts() {
    try {
      const response = await fetch("/api/protected/producten");
      const data = await response.json();
      if (!response.ok) onMessage(data.error ?? "Laden mislukt");
      setProducts(data.data ?? []);
    } catch {
      onMessage("Laden mislukt");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSort(header: string) {
    if (sortColumn === header) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc");
    } else {
      setSortColumn(header);
      setSortDirection("asc");
    }
  }

  const sortedProducts = [...products].sort((a, b) => {
    const direction = sortDirection === "asc" ? 1 : -1;
    switch (sortColumn) {
      case "Prijs":
        return (a.prijs - b.prijs) * direction;
      case "Tegoed":
        return (a.credit - b.credit) * direction;
      case "Status":
        return (a.status ?? "").localeCompare(b.status ?? "", "nl") * direction;
      default:
        return (a.titel ?? "").localeCompare(b.titel ?? "", "nl") * direction;
    }
  });

  async function saveProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = event.currentTarget;
    const form = new FormData(target);
    const { ok, data } = await sendJson("/api/protected/producten", "POST", {
      id: editing?.id,
      titel: String(form.get("titel") ?? ""),
      omschrijving: String(form.get("omschrijving") ?? ""),
      prijs: Number(form.get("prijs")),
      credit: Number(form.get("credit")),
      status: String(form.get("status") ?? "1"),
    });
    onMessage(ok ? "Product opgeslagen" : data.error ?? "Product niet opgeslagen");
    if (ok) {
      setFormMode(null);
      await loadProducts();
    }
  }

  function handleDeleteClick(event: React.MouseEvent<HTMLElement>, product: ProductRow) {
    setDeleteAnchorEl(event.currentTarget);
    setProductToDelete(product);
  }

  async function handleDeleteConfirm() {
    if (!productToDelete) return;
    const { ok, data } = await sendJson("/api/protected/producten", "DELETE", { id: productToDelete.id });
    onMessage(ok ? "Product verwijderd" : data.error ?? "Product niet verwijderd");
    if (ok) {
      if (editing?.id === productToDelete.id) setFormMode(null);
      await loadProducts();
    }
    setDeleteAnchorEl(null);
    setProductToDelete(null);
  }

  const fieldClass = "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900";

  return (
    <div>
      <PageHeader
        title="Producten"
        actions={
          <Button icon={FiPlus} onClick={() => setFormMode("new")}>
            Nieuw product
          </Button>
        }
      />

      {message && <p role="status" className="mb-4 text-sm text-gray-700">{message}</p>}

      {formMode && (
        <form
          className="mb-6 grid max-w-lg gap-3 rounded-lg border border-gray-200 bg-white p-4"
          key={editing?.id ?? "new"}
          onSubmit={(event) => void saveProduct(event)}
        >
          <h2 className="font-semibold text-gray-900">
            {editing ? `Product ${editing.titel || editing.id} wijzigen` : "Nieuw product"}
          </h2>
          <label className="text-sm font-medium text-gray-700">
            Titel
            <input className={fieldClass} name="titel" defaultValue={editing?.titel ?? ""} required />
          </label>
          <label className="text-sm font-medium text-gray-700">
            Omschrijving
            <textarea className={fieldClass} name="omschrijving" defaultValue={editing?.omschrijving ?? ""} />
          </label>
          <label className="text-sm font-medium text-gray-700">
            Prijs
            <input className={fieldClass} name="prijs" type="number" step="0.01" defaultValue={editing?.prijs ?? ""} required />
          </label>
          <label className="text-sm font-medium text-gray-700">
            Tegoed
            <input className={fieldClass} name="credit" type="number" step="0.01" defaultValue={editing?.credit ?? ""} required />
          </label>
          <label className="text-sm font-medium text-gray-700">
            Status
            <select className={fieldClass} name="status" defaultValue={editing?.status ?? "1"}>
              <option value="1">Actief</option>
              <option value="0">Inactief</option>
            </select>
          </label>
          <div className="flex gap-2">
            <Button type="submit">Opslaan</Button>
            <Button variant="secondary" onClick={() => setFormMode(null)}>Annuleren</Button>
          </div>
        </form>
      )}

      {loading ? (
        <LoadingSpinner message="Producten laden" />
      ) : (
        <>
          <p className="text-sm text-gray-500">
            {sortedProducts.length} {sortedProducts.length === 1 ? "product" : "producten"}
          </p>
          <Table
            columns={[
              {
                header: "Titel",
                accessor: (product) => (
                  <span className={product.status === "1" ? "" : "text-gray-500"}>{product.titel || "—"}</span>
                ),
              },
              {
                header: "Prijs",
                accessor: (product) => formatEuro(product.prijs),
              },
              {
                header: "Tegoed",
                accessor: (product) => formatEuro(product.credit),
              },
              {
                header: "Status",
                accessor: (product) => (
                  product.status === "1" ? <Badge color="green">Actief</Badge> : <Badge color="red">Inactief</Badge>
                ),
              },
              {
                header: "Acties",
                className: "w-px",
                accessor: (product) => (
                  <IconButtonGroup>
                    <IconButton icon={FiEdit2} label="Bewerken" onClick={() => setFormMode(product)} />
                    <IconButton
                      icon={FiTrash2}
                      label="Verwijderen"
                      variant="danger"
                      onClick={(event) => handleDeleteClick(event, product)}
                    />
                  </IconButtonGroup>
                ),
              },
            ]}
            data={sortedProducts}
            className="mt-2"
            onRowClick={(product) => setFormMode(product)}
            getRowClassName={(product) => {
              if (editing?.id === product.id) return "bg-blue-50";
              if (product.status !== "1") return "opacity-50 bg-gray-100";
              return "";
            }}
            emptyMessage="Geen producten gevonden"
            sortableColumns={["Titel", "Prijs", "Tegoed", "Status"]}
            sortColumn={sortColumn}
            sortDirection={sortDirection}
            onSort={handleSort}
          />
        </>
      )}

      <ConfirmPopover
        open={Boolean(deleteAnchorEl)}
        anchorEl={deleteAnchorEl}
        onClose={() => {
          setDeleteAnchorEl(null);
          setProductToDelete(null);
        }}
        onConfirm={() => void handleDeleteConfirm()}
        title="Product verwijderen"
        message={
          productToDelete?.titel
            ? `Weet je zeker dat je product ${productToDelete.titel} wilt verwijderen? Dit kan niet ongedaan worden gemaakt.`
            : "Weet je zeker dat je dit product wilt verwijderen? Dit kan niet ongedaan worden gemaakt."
        }
        confirmText="Verwijderen"
        cancelText="Annuleren"
      />
    </div>
  );
};

export default AccountsComponent;
