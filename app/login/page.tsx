"use client";
import { useState } from "react";

export default function Login() {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const r = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: pw }),
    }).catch(() => null);
    setBusy(false);
    if (r?.ok) window.location.href = "/";
    else setErr(r ? "Esa no es la contraseña." : "Sin conexión.");
  }

  return (
    <main className="login">
      <form onSubmit={submit}>
        <h1 className="in">
          Lo que<br />ganas<b>.</b>
        </h1>
        <p className="in in-1">Me Cago en el Diablo, sin adornos.</p>
        <label className="in in-2">
          Contraseña
          <input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus required />
        </label>
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
        <button className="act in in-3" disabled={busy || !pw}>
          {busy ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </main>
  );
}
