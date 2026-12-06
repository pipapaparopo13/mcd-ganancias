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
    else setErr(r ? "Contraseña incorrecta" : "Sin conexión");
  }

  return (
    <main className="login">
      <form onSubmit={submit}>
        <h1>
          Me cago<br />en el diablo<span>.</span>
        </h1>
        <p className="note">Lo que ganas, sin adornos.</p>
        <label className="field">
          <span>Contraseña</span>
          <input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus required />
        </label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn solid" disabled={busy || !pw}>
          {busy ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </main>
  );
}
