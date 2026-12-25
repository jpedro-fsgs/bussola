import Link from "next/link";
import { Compass } from "lucide-react";

export default function NotFound() {
  return (
    <div className="container">
      <div className="empty-state" style={{ marginTop: 48 }}>
        <div className="brand-mark" style={{ margin: "0 auto 14px" }}><Compass size={22} aria-hidden /></div>
        <h3>Ativo não encontrado na base pública</h3>
        <p>
          Não há ticker com esse código no catálogo CVM/B3 carregado. Confira a grafia (ex.: <b>PETR4</b>, <b>VALE3</b>, <b>BOVA11</b>) ou busque pelo nome da empresa na barra superior.
        </p>
        <Link href="/" className="btn btn-primary btn-sm">Voltar ao início</Link>
      </div>
    </div>
  );
}
