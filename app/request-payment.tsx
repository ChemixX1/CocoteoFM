"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useId, useState } from "react";
import { ArrowLeft, ArrowUpRight, Check, Clock3, Copy, FileCheck2, Upload, X } from "lucide-react";
import { translations, type Lang } from "@/lib/i18n";
import { binanceRequest, maxReceiptSize, receiptPartSize, solanaAddress, type Payment } from "@/lib/payment";

function CopyValue({ label, value, display, lang }: { label: string; value: string; display?: string; lang: Lang }) {
  const t = translations[lang].chat;
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  return <div className="receipt-copy-block">
    <span className="receipt-field-label">{label}</span>
    <div className="receipt-copy-row">
      <span className="receipt-copy-value">{display || value}</span>
      <button type="button" className="receipt-copy-btn" aria-label={copied ? t.copiedLabel : t.copyAria + " " + label}
        onClick={() => navigator.clipboard?.writeText(value).then(() => setCopied(true)).catch(() => {})}>
        {copied ? <Check size={15} /> : <Copy size={15} />}
      </button>
    </div>
  </div>;
}

export default function RequestPayment({ id, lang, onBack, onVerified }: {
  id: string; lang: Lang; onBack: (payment: Payment | null) => void; onVerified: () => void;
}) {
  const t = translations[lang].chat;
  const inputId = useId(), gradient = useId();
  const [payment, setPayment] = useState<Payment | null>(null);
  const [loadError, setLoadError] = useState<"missing" | "network" | null>(null);
  const [rail, setRail] = useState<"pay" | "solana">("pay");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<"format" | "send" | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>, loading = false;
    async function refresh() {
      if (loading || document.hidden || controller.signal.aborted) return;
      loading = true;
      clearTimeout(timer);
      let poll = true;
      try {
        const response = await fetch("/api/payments?id=" + encodeURIComponent(id), {
          cache: "no-store", signal: controller.signal,
        });
        if (response.status === 404 || response.status === 403) {
          setLoadError("missing");
          poll = false;
          return;
        }
        if (!response.ok) throw Error();
        const next: Payment = await response.json();
        if (controller.signal.aborted) return;
        setLoadError(null);
        setPayment(next);
        poll = next.status === "review" || (next.method === "paypal" && next.status === "pending");
        if (next.status === "verified") onVerified();
      } catch {
        if (!controller.signal.aborted) setLoadError("network");
      } finally {
        loading = false;
        if (poll && !controller.signal.aborted) timer = setTimeout(refresh, 5000);
      }
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [id, revision, onVerified]);

  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  async function upload(event: React.FormEvent) {
    event.preventDefault();
    if (!file || !payment || busy) return;
    setBusy(true);
    setUploadError(null);
    try {
      const key = crypto.randomUUID();
      let state = payment.status;
      for (let offset = 0; offset < file.size; offset += receiptPartSize) {
        const query = new URLSearchParams({ id, upload: key, size: String(file.size), part: String(offset / receiptPartSize) });
        const response = await fetch("/api/payments/receipt?" + query, { method: "PUT",
          body: file.slice(offset, offset + receiptPartSize) });
        if (response.status === 415) { setUploadError("format"); return; }
        if (!response.ok) throw Error();
        state = ((await response.json()) as Pick<Payment, "status">).status;
      }
      if (state !== "review" && state !== "verified") throw Error();
      setPreview("");
      setFile(null);
      setPayment({ ...payment, status: state });
      setRevision(n => n + 1);
    } catch {
      setUploadError("send");
      setRevision(n => n + 1);
    } finally {
      setBusy(false);
    }
  }

  if (payment?.status === "verified") return (
    <div className="payment-thanks" role="status">
      <svg className="support-bolt" aria-hidden="true" width="92" height="108" viewBox="0 0 92 108">
        <defs><linearGradient id={gradient} x1="0" y1="0" x2="0.65" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor="#fff681" /><stop offset=".45" stopColor="#ffc534" /><stop offset="1" stopColor="#ff731e" />
        </linearGradient></defs>
        <path d="M58 6 12 59h28l-9 43 50-63H51z" stroke={`url(#${gradient})`} fill="#452322" strokeWidth="4" strokeLinejoin="round" />
      </svg>
      <strong>{t.supportThanks}</strong>
    </div>
  );
  return <div className="receipt-section" role="region" aria-label={t.paymentMethodsAria}>
    <div className="receipt-topbar"><button className="receipt-back-btn" type="button" onClick={() => onBack(payment)} disabled={busy}>
      <ArrowLeft size={14} />{t.backToDetails}</button></div>
    {loadError && <p role="status" className="composer-notice">{loadError === "missing" ? t.paymentMissing : t.paymentUnavailable}</p>}
    {!payment ? (!loadError && <p role="status" className="receipt-method-note">{t.checkingPayment}</p>)
      : payment.status === "review" ? <div className="receipt-review" role="status">
        <Clock3 aria-hidden="true" /><strong>{t.receiptReview}</strong><p>{t.receiptWait}</p>
      </div>
      : <form className="receipt-form" onSubmit={upload}>
        <div className="receipt-payment-card" data-method={payment.method}>
          {payment.method === "paypal" ? <div className="receipt-method-info">
            <div className="receipt-card-head"><span className="receipt-method-badge is-paypal">PayPal</span>
              <strong className="receipt-amount-pill">{t.paypalFixedAmount}</strong></div>
            <p className="receipt-method-note">{t.paypalWait}</p>
            {payment.checkout && <a className="payment-external-btn" href={payment.checkout} target="_blank" rel="noopener noreferrer">
              {t.paypalGoBtn}<ArrowUpRight size={15} /></a>}
          </div> : payment.method === "yape" ? <div className="receipt-yape-layout">
            <div className="receipt-qr-frame"><img className="yape-qr-img" src="/art/yape-qr.webp" alt={t.yapeQrAlt} width={400} height={400} decoding="async" draggable={false} /></div>
            <div className="receipt-yape-info"><CopyValue label={t.yapeNumberLabel} value="925657700" display={t.yapeNumber} lang={lang} />
              <p className="receipt-pay-amount">{t.yapeAmountLabel} · {t.yapeFixedAmount}</p></div>
          </div> : <div className="receipt-method-info">
            <div className="receipt-card-head"><span className="receipt-method-badge is-binance">Binance</span>
              <strong className="receipt-amount-pill">{t.binanceFixedAmount}</strong></div>
            <div className="binance-rails" role="group" aria-label="Binance">
              <button type="button" aria-pressed={rail === "pay"} onClick={() => setRail("pay")}>Binance Pay</button>
              <button type="button" aria-pressed={rail === "solana"} onClick={() => setRail("solana")}>{t.solanaDeposit}</button>
            </div>
            <div className="binance-instructions">
              <img className="binance-qr" src={rail === "pay" ? "/art/binance-pay-qr.webp" : "/art/binance-solana-qr.webp"}
                width={rail === "pay" ? 466 : 384} height={rail === "pay" ? 466 : 384}
                alt={rail === "pay" ? "QR Binance Pay" : "QR USDT · Solana"} decoding="async" draggable={false} />
              <div className="binance-action">{rail === "pay" ? <>
                <p>{t.binanceScan}</p><a className="payment-external-btn binance-link" href={binanceRequest} target="_blank" rel="noopener noreferrer">
                  {t.binanceRequest}<ArrowUpRight size={15} /></a>
              </> : <><p>{t.solanaNetwork}</p><CopyValue label={t.depositAddress} value={solanaAddress} lang={lang} /></>}</div>
            </div>
          </div>}
        </div>
        {payment.method !== "paypal" && <>
          {payment.status === "rejected" && <p className="composer-notice" role="status">{t.receiptRejected}</p>}
          <div className="receipt-dropzone" data-disabled={busy || undefined}>
            <input id={inputId} type="file" className="receipt-file-input" accept="image/jpeg,image/png,image/webp,application/pdf"
              disabled={busy} aria-label={t.uploadReceiptCta} onChange={event => {
                const next = event.target.files?.[0];
                if (!next) return;
                const valid = ["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(next.type) && next.size > 0 && next.size <= maxReceiptSize;
                setUploadError(valid ? null : "format");
                setPreview(valid && next.type.startsWith("image/") ? URL.createObjectURL(next) : "");
                setFile(valid ? next : null);
                event.target.value = "";
              }} />
            {file ? <div className="receipt-preview-row"><label htmlFor={inputId} className="receipt-preview-hit">
              {preview ? <img className="receipt-thumb" src={preview} alt="" width={48} height={48} decoding="async" draggable={false} /> : <FileCheck2 size={22} />}
              <span className="receipt-meta"><span className="receipt-filename">{file.name}</span>
                <span className="receipt-filesize">{Math.ceil(file.size / 1024)} KB</span></span>
            </label><button className="receipt-remove-btn" type="button" aria-label={t.removeReceiptAria} disabled={busy}
              onClick={() => { setPreview(""); setFile(null); setUploadError(null); }}><X size={16} /></button></div>
            : <label htmlFor={inputId} className="receipt-empty"><span className="receipt-empty-title"><Upload size={15} />{t.uploadReceiptCta}</span>
              <span className="receipt-empty-hint">{t.uploadReceiptHint}</span></label>}
          </div>
          {uploadError && <p className="composer-notice" role="alert">{uploadError === "format" ? t.invalidReceiptError : t.sendFailed}</p>}
          <button className="request-submit-button" type="submit" disabled={!file || busy}>{busy ? t.uploading : t.receiptSubmit}</button>
        </>}
      </form>}
  </div>;
}
