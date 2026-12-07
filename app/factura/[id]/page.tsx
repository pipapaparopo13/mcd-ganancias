import { migrate, rowToApunte, sql, hasDb } from "@/lib/db";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

// Factura simplificada de una venta, lista para imprimir o guardar en PDF.
export default async function Factura({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!hasDb()) notFound();
  await migrate();
  const [r] = await sql()`select * from apuntes where id = ${Number(id) || 0} and tipo = 'venta'`;
  if (!r) notFound();
  const a = rowToApunte(r);
  const fecha = new Date(a.fecha + "T12:00:00Z").toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
  return (
    <main style={{ background: "#fff", color: "#111", minHeight: "100vh", padding: "48px 24px", fontFamily: "Helvetica, Arial, sans-serif" }}>
      <div style={{ maxWidth: 720, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 24, flexWrap: "wrap" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 28 }}>Factura simplificada</h1>
            <p style={{ margin: "6px 0 0" }}>Nº <b>{a.numero ?? "pendiente"}</b> · {fecha}</p>
          </div>
          <div style={{ textAlign: "right", lineHeight: 1.5 }}>
            <b>{process.env.EMISOR_NOMBRE || "Me Cago en el Diablo"}</b>
            <br />NIF {process.env.EMISOR_NIF || "(pendiente)"}
            <br />{process.env.EMISOR_DIRECCION || ""}
          </div>
        </div>
        <p style={{ marginTop: 32 }}>Cliente: {a.contraparte || "Cliente final"}{a.pais ? ` (${a.pais})` : ""}</p>
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 16 }}>
          <tbody>
            <tr style={{ borderBottom: "1px solid #ddd" }}><td style={{ padding: "10px 0" }}>{a.concepto}</td><td style={{ textAlign: "right" }}>{eur.format(a.base)}</td></tr>
            <tr><td style={{ padding: "10px 0" }}>IVA {a.tipo_iva} %</td><td style={{ textAlign: "right" }}>{eur.format(a.cuota_iva)}</td></tr>
            <tr style={{ borderTop: "2px solid #111", fontWeight: 700 }}><td style={{ padding: "10px 0" }}>Total (IVA incluido)</td><td style={{ textAlign: "right" }}>{eur.format(a.total)}</td></tr>
          </tbody>
        </table>
        {a.notas && <p style={{ color: "#b00", marginTop: 16 }}>{a.notas}</p>}
        <p style={{ marginTop: 40, color: "#666", fontSize: 13 }}>Para guardarla en PDF: Archivo › Imprimir › Guardar como PDF.</p>
      </div>
    </main>
  );
}
