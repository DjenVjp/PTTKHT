"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { link } from "./client";

type EvidencePreviewProps = {
  id: string;
  revision: number;
  alt: string;
  title: string;
  subtitle?: string;
  openInLightboxOnLink?: boolean;
};

function EvidenceLightbox({
  src,
  downloadHref,
  alt,
  title,
  subtitle,
  onClose,
}: {
  src: string;
  downloadHref: string;
  alt: string;
  title: string;
  subtitle?: string;
  onClose: () => void;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [ratio, setRatio] = useState(16 / 9);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="evidence-lightbox"
      className="fixed inset-0 z-[9999] flex h-dvh w-screen flex-col bg-black/90 text-white"
    >
      <header className="flex h-12 shrink-0 items-center justify-between gap-4 border-b border-white/15 bg-black/75 px-4 sm:px-6">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">{title}</p>
          {subtitle && <p className="truncate text-xs text-white/70">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <a
            href={downloadHref}
            className="rounded-md border border-white/25 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Tải ảnh gốc
          </a>
          <button
            ref={closeButtonRef}
            type="button"
            data-testid="evidence-lightbox-close"
            aria-label="Đóng xem phóng to"
            onClick={onClose}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-white/30 bg-white/10 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <span aria-hidden="true">✕</span>
            <span>Đóng</span>
          </button>
        </div>
      </header>
      <div
        data-testid="evidence-lightbox-backdrop"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
        className="flex min-h-0 flex-1 items-center justify-center p-2 sm:p-3"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          data-testid="evidence-lightbox-image"
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            if (naturalWidth > 0 && naturalHeight > 0) {
              setRatio(naturalWidth / naturalHeight);
            }
          }}
          style={{
            width: `min(90vw, calc(min(86dvh, calc(100dvh - 6.5rem)) * ${ratio}))`,
            height: "auto",
            maxWidth: "92vw",
            maxHeight: "calc(100dvh - 6.5rem)",
          }}
          className="block rounded border border-white/20 bg-black object-contain shadow-2xl"
        />
      </div>
      <footer className="flex h-8 shrink-0 items-center justify-center bg-black/60 px-4 text-xs text-white/75">
        Nhấn Esc hoặc bấm vùng tối bên ngoài ảnh để đóng
      </footer>
    </div>
  );

  return createPortal(modal, document.body);
}

export function EvidencePreview({
  id,
  revision,
  alt,
  title,
  subtitle,
  openInLightboxOnLink = false,
}: EvidencePreviewProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const inlineHref = `/api/v1/evidence/${id}/download?inline=1`;
  const downloadHref = `/api/v1/evidence/${id}/download`;

  function openLightbox(trigger: HTMLElement | null) {
    triggerRef.current = trigger;
    setOpen(true);
  }

  function closeLightbox() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleViewLinkClick(event: MouseEvent<HTMLAnchorElement>) {
    if (!openInLightboxOnLink) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    openLightbox(event.currentTarget);
  }

  return (
    <>
      <button
        type="button"
        onClick={(event) => openLightbox(event.currentTarget)}
        aria-label={`Phóng to ${alt}`}
        className="group relative block w-full cursor-zoom-in overflow-hidden rounded-md border border-outline bg-canvas text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={inlineHref}
          alt={alt}
          loading="lazy"
          className="max-h-72 w-full object-contain transition-opacity group-hover:opacity-95"
        />
        <span className="pointer-events-none absolute right-2 bottom-2 rounded bg-black/75 px-2.5 py-1 text-xs font-semibold text-white">
          Phóng to ảnh
        </span>
      </button>
      <div className="flex flex-wrap gap-4 text-sm">
        <button
          type="button"
          className={link}
          onClick={(event) => openLightbox(event.currentTarget)}
        >
          Phóng to ảnh {revision}
        </button>
        <a
          className={link}
          href={inlineHref}
          target={openInLightboxOnLink ? undefined : "_blank"}
          rel={openInLightboxOnLink ? undefined : "noreferrer"}
          onClick={handleViewLinkClick}
        >
          Xem ảnh {revision}
        </a>
        <a className={link} href={downloadHref}>
          Tải ảnh {revision}
        </a>
      </div>
      {open && (
        <EvidenceLightbox
          src={inlineHref}
          downloadHref={downloadHref}
          alt={alt}
          title={title}
          subtitle={subtitle}
          onClose={closeLightbox}
        />
      )}
    </>
  );
}
