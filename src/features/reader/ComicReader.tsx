import { useCallback, useEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Crop,
  Image as ImageIcon,
  Maximize2,
  MoveHorizontal,
  MoveVertical,
  Star,
  Trash2,
  ZoomIn,
  ZoomOut,
  EyeOff,
  Eye,
} from "lucide-react";
import { api, libraryBgUrl, pageUrl, singleIssueBgUrl } from "../../services/api";
import { useAppStore } from "../../stores/useAppStore";
import type { Comic, FitMode, NormalizedCropRect } from "../../types/models";
import { pdfjsLib } from "./pdfWorker";
import { PanelCropPopover } from "../panel-capture/PanelCropPopover";
import { LibraryBackgroundModal } from "../library/LibraryBackgroundModal";

interface ComicReaderProps {
  comic: Comic;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 5.0;

export function ComicReader({ comic }: ComicReaderProps) {
  const libraries = useAppStore((s) => s.libraries);
  const settings = useAppStore((s) => s.settings);
  const bgBust = useAppStore((s) => s.bgBust);
  const bumpBgBust = useAppStore((s) => s.bumpBgBust);
  const refreshSettings = useAppStore((s) => s.refreshSettings);
  const closeReader = useAppStore((s) => s.closeReader);
  const updateActiveComic = useAppStore((s) => s.updateActiveComic);
  const bumpThumbBust = useAppStore((s) => s.bumpThumbBust);
  const notify = useAppStore((s) => s.notify);

  const [bgLoadError, setBgLoadError] = useState(false);
  const [showLibBgModal, setShowLibBgModal] = useState(false);
  const [showSingleBgMenu, setShowSingleBgMenu] = useState(false);

  const activeLibrary =
    comic.libraryId !== null
      ? libraries.find((l) => l.id === comic.libraryId)
      : undefined;

  const readerBgUrl =
    comic.libraryId !== null
      ? activeLibrary?.backgroundImage
        ? libraryBgUrl(comic.libraryId, bgBust)
        : null
      : settings.singleIssueBgImage
      ? singleIssueBgUrl(bgBust)
      : null;

  useEffect(() => {
    setBgLoadError(false);
  }, [readerBgUrl]);

  const [pageIndex, setPageIndex] = useState<number>(
    Math.max(0, comic.currentPage)
  );
  const [totalPages, setTotalPages] = useState<number>(comic.pageCount);
  const [fitMode, setFitMode] = useState<FitMode>(settings.defaultFitMode);
  const [zoom, setZoom] = useState<number>(1.0);
  const [hudVisible, setHudVisible] = useState<boolean>(true);
  const [loadingPage, setLoadingPage] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Natural page dimensions (pixels for image or 1x viewport units for PDF)
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({
    w: 1000,
    h: 1500,
  });
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({
    w: window.innerWidth,
    h: window.innerHeight,
  });

  // PDF document ref
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfRenderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const pdfThumbCachedRef = useRef<boolean>(false);

  // Viewport & page element refs
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pageSurfaceRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef<number>(zoom);
  zoomRef.current = zoom;
  const lastGKeyTimeRef = useRef<number>(0);

  // Drag-to-pan state
  const panStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
    moved: false,
  });
  const [isPanning, setIsPanning] = useState(false);

  // Panel crop state
  const [cropMode, setCropMode] = useState(false);
  const [dragCropStart, setDragCropStart] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [cropRect, setCropRect] = useState<NormalizedCropRect | null>(null);
  const [popoverAnchor, setPopoverAnchor] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [savingPanel, setSavingPanel] = useState(false);

  const isPdf = comic.format === "pdf";

  // Track viewport size
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportSize({
          w: entry.contentRect.width,
          h: entry.contentRect.height,
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load PDF document when comic is a PDF
  useEffect(() => {
    if (!isPdf) return;
    let cancelled = false;
    setLoadingPage(true);
    setErrorMsg(null);
    pdfThumbCachedRef.current = false;

    const loadPdf = async () => {
      try {
        const buffer = await api.getPdfData(comic.id);
        if (cancelled) return;
        const loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(buffer),
        });
        const doc = await loadingTask.promise;
        if (cancelled) {
          void doc.destroy();
          return;
        }
        pdfDocRef.current = doc;
        setTotalPages(doc.numPages);
        const startPage = Math.min(Math.max(0, comic.currentPage), doc.numPages - 1);
        setPageIndex(startPage);

        // Cache page 1 thumbnail once if not yet generated
        if (!pdfThumbCachedRef.current) {
          pdfThumbCachedRef.current = true;
          try {
            const p1 = await doc.getPage(1);
            const vp = p1.getViewport({ scale: 0.6 });
            const off = document.createElement("canvas");
            off.width = Math.max(1, Math.round(vp.width));
            off.height = Math.max(1, Math.round(vp.height));
            const ctx = off.getContext("2d");
            if (ctx) {
              await p1.render({ canvas: off, canvasContext: ctx, viewport: vp }).promise;
              const dataUrl = off.toDataURL("image/png");
              await api.cachePdfThumbnail(comic.id, dataUrl);
              bumpThumbBust();
            }
          } catch {
            // Non-fatal thumbnail caching failure
          }
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(`Failed to open PDF: ${String(err)}`);
          setLoadingPage(false);
        }
      }
    };

    void loadPdf();

    return () => {
      cancelled = true;
      if (pdfRenderTaskRef.current) {
        pdfRenderTaskRef.current.cancel();
        pdfRenderTaskRef.current = null;
      }
      if (pdfDocRef.current) {
        void pdfDocRef.current.destroy();
        pdfDocRef.current = null;
      }
    };
  }, [comic.id, comic.currentPage, isPdf, bumpThumbBust]);

  // Compute display dimensions from natural size, viewport, fit mode, and zoom
  const padX = 48;
  const padY = hudVisible ? 116 : 32;
  const availW = Math.max(200, viewportSize.w - padX);
  const availH = Math.max(200, viewportSize.h - padY);

  const baseScale =
    fitMode === "fit-width"
      ? availW / Math.max(1, naturalSize.w)
      : availH / Math.max(1, naturalSize.h);

  const displayW = Math.max(80, Math.round(naturalSize.w * baseScale * zoom));
  const displayH = Math.max(80, Math.round(naturalSize.h * baseScale * zoom));

  // Render current PDF page onto canvas whenever pageIndex or displayW/zoom changes
  useEffect(() => {
    if (!isPdf) return;
    const doc = pdfDocRef.current;
    if (!doc || totalPages === 0) return;

    let cancelled = false;

    const renderPdfPage = async () => {
      try {
        if (pdfRenderTaskRef.current) {
          pdfRenderTaskRef.current.cancel();
          pdfRenderTaskRef.current = null;
        }
        const page = await doc.getPage(pageIndex + 1);
        if (cancelled) return;

        const baseVp = page.getViewport({ scale: 1.0 });
        if (
          Math.abs(baseVp.width - naturalSize.w) > 1 ||
          Math.abs(baseVp.height - naturalSize.h) > 1
        ) {
          setNaturalSize({ w: baseVp.width, h: baseVp.height });
        }

        const canvas = pdfCanvasRef.current;
        if (!canvas) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetScale = Math.min(
          4.0,
          Math.max(0.5, (displayW / Math.max(1, baseVp.width)) * dpr)
        );
        const vp = page.getViewport({ scale: targetScale });

        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));

        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const task = page.render({ canvas, canvasContext: ctx, viewport: vp });
        pdfRenderTaskRef.current = task;
        await task.promise;
        if (!cancelled) {
          setLoadingPage(false);
        }
      } catch (err) {
        const msg = String(err);
        if (!cancelled && !msg.includes("RenderingCancelledException")) {
          setErrorMsg(`Failed to render PDF page: ${msg}`);
          setLoadingPage(false);
        }
      }
    };

    void renderPdfPage();
    return () => {
      cancelled = true;
    };
  }, [isPdf, pageIndex, totalPages, displayW, naturalSize.w, naturalSize.h]);

  // Preload adjacent pages for archive comics (CBZ/CBR/CB7)
  useEffect(() => {
    if (isPdf || totalPages <= 0) return;
    const toPreload = [pageIndex + 1, pageIndex + 2, pageIndex - 1].filter(
      (i) => i >= 0 && i < totalPages
    );
    const imgs = toPreload.map((idx) => {
      const img = new Image();
      img.src = pageUrl(comic.id, idx);
      return img;
    });
    return () => {
      imgs.forEach((img) => {
        img.src = "";
      });
    };
  }, [comic.id, isPdf, pageIndex, totalPages]);

  // Save reading progress whenever pageIndex or totalPages changes
  useEffect(() => {
    if (totalPages <= 0) return;
    const timer = window.setTimeout(() => {
      void api
        .updateReadingProgress(comic.id, pageIndex, totalPages)
        .then((updated) => updateActiveComic(updated))
        .catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [comic.id, pageIndex, totalPages, updateActiveComic]);

  // Navigation helpers
  const goToPage = useCallback(
    (nextIdx: number) => {
      if (totalPages <= 0) return;
      const clamped = Math.max(0, Math.min(totalPages - 1, nextIdx));
      if (clamped === pageIndex) return;
      setCropRect(null);
      setPopoverAnchor(null);
      if (!isPdf) setLoadingPage(true);
      setPageIndex(clamped);
      if (containerRef.current) {
        containerRef.current.scrollTop = 0;
      }
    },
    [totalPages, pageIndex, isPdf]
  );

  const nextPage = useCallback(() => goToPage(pageIndex + 1), [goToPage, pageIndex]);
  const prevPage = useCallback(() => goToPage(pageIndex - 1), [goToPage, pageIndex]);

  // Cursor-anchored zoom (Ctrl + Wheel, trackpad pinch, Ctrl + / -)
  const applyZoom = useCallback(
    (nextZoomRaw: number, clientX?: number, clientY?: number) => {
      const container = containerRef.current;
      const surface = pageSurfaceRef.current;
      const clamped = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, Math.round(nextZoomRaw * 100) / 100)
      );
      if (!container || !surface || clamped === zoomRef.current) {
        zoomRef.current = clamped;
        setZoom(clamped);
        return;
      }

      const containerRect = container.getBoundingClientRect();
      const surfaceRect = surface.getBoundingClientRect();

      const pointerX =
        clientX !== undefined
          ? clientX - containerRect.left
          : containerRect.width / 2;
      const pointerY =
        clientY !== undefined
          ? clientY - containerRect.top
          : containerRect.height / 2;

      const offsetInPageX =
        pointerX - (surfaceRect.left - containerRect.left);
      const offsetInPageY =
        pointerY - (surfaceRect.top - containerRect.top);
      const relX = offsetInPageX / Math.max(1, surfaceRect.width);
      const relY = offsetInPageY / Math.max(1, surfaceRect.height);

      zoomRef.current = clamped;
      setZoom(clamped);

      requestAnimationFrame(() => {
        const newSurface = pageSurfaceRef.current;
        if (!newSurface || !containerRef.current) return;
        const newRect = newSurface.getBoundingClientRect();
        const cRect = containerRef.current.getBoundingClientRect();
        const pageLeftInScroll =
          newRect.left - cRect.left + containerRef.current.scrollLeft;
        const pageTopInScroll =
          newRect.top - cRect.top + containerRef.current.scrollTop;

        containerRef.current.scrollLeft =
          pageLeftInScroll + relX * newRect.width - pointerX;
        containerRef.current.scrollTop =
          pageTopInScroll + relY * newRect.height - pointerY;
      });
    },
    []
  );

  // Attach wheel (mouse Ctrl+Wheel + trackpad pinch), WebKit gesture, and 2-finger touch pinch listeners
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        // Smooth proportional scaling for trackpad pinch (small fractional deltaY)
        // vs crisp step for discrete mouse wheel clicks
        const isDiscreteMouseWheel =
          e.deltaMode !== 0 ||
          (Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY));
        const factor = isDiscreteMouseWheel
          ? e.deltaY < 0
            ? 1.12
            : 1 / 1.12
          : Math.exp(-Math.max(-35, Math.min(35, e.deltaY)) * 0.01);
        applyZoom(zoomRef.current * factor, e.clientX, e.clientY);
      }
    };

    // WebKit native trackpad gesture fallback (Safari / WebKitGTK)
    type WebKitGestureEvent = Event & {
      scale: number;
      clientX?: number;
      clientY?: number;
    };
    let gestureBaseZoom = 1.0;

    const handleGestureStart = (raw: Event) => {
      raw.preventDefault();
      gestureBaseZoom = zoomRef.current;
    };
    const handleGestureChange = (raw: Event) => {
      raw.preventDefault();
      const ev = raw as WebKitGestureEvent;
      if (typeof ev.scale === "number" && ev.scale > 0) {
        applyZoom(gestureBaseZoom * ev.scale, ev.clientX, ev.clientY);
      }
    };

    // 2-finger touch pinch fallback (touchscreens / Wayland touchpads)
    let touchBaseZoom = 1.0;
    let touchStartDist = 0;

    const getTouchDistance = (t1: Touch, t2: Touch) =>
      Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        touchStartDist = getTouchDistance(e.touches[0], e.touches[1]);
        touchBaseZoom = zoomRef.current;
      }
    };
    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && touchStartDist > 0) {
        e.preventDefault();
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        applyZoom(touchBaseZoom * (dist / touchStartDist), midX, midY);
      }
    };
    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        touchStartDist = 0;
      }
    };

    el.addEventListener("wheel", handleWheel, { passive: false });
    el.addEventListener("gesturestart", handleGestureStart, { passive: false });
    el.addEventListener("gesturechange", handleGestureChange, { passive: false });
    el.addEventListener("touchstart", handleTouchStart, { passive: true });
    el.addEventListener("touchmove", handleTouchMove, { passive: false });
    el.addEventListener("touchend", handleTouchEnd, { passive: true });

    return () => {
      el.removeEventListener("wheel", handleWheel);
      el.removeEventListener("gesturestart", handleGestureStart);
      el.removeEventListener("gesturechange", handleGestureChange);
      el.removeEventListener("touchstart", handleTouchStart);
      el.removeEventListener("touchmove", handleTouchMove);
      el.removeEventListener("touchend", handleTouchEnd);
    };
  }, [applyZoom]);

  // Keyboard shortcuts (Vim h/j/k/l, H/L, gg/G, Ctrl+d/u, Ctrl +/-/0, Arrows, etc.)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA")
      ) {
        return;
      }

      if (e.key === "Escape") {
        if (cropMode || cropRect) {
          setCropMode(false);
          setCropRect(null);
          setPopoverAnchor(null);
          setDragCropStart(null);
        } else {
          closeReader();
        }
        return;
      }

      if (cropMode) return;

      const hasMod = e.ctrlKey || e.metaKey;
      const container = containerRef.current;

      // Zoom shortcuts: Ctrl + +/-/0 (preventing browser/WebView zoom) and plain +/-/0
      if (
        e.key === "+" ||
        e.key === "=" ||
        e.code === "NumpadAdd" ||
        (hasMod && e.code === "Equal")
      ) {
        e.preventDefault();
        applyZoom(zoomRef.current * 1.15);
        return;
      }
      if (
        e.key === "-" ||
        e.key === "_" ||
        e.code === "NumpadSubtract" ||
        (hasMod && e.code === "Minus")
      ) {
        e.preventDefault();
        applyZoom(zoomRef.current / 1.15);
        return;
      }
      if (e.key === "0" || (hasMod && e.code === "Digit0") || e.code === "Numpad0") {
        e.preventDefault();
        applyZoom(1.0);
        return;
      }

      // Vim half-page scroll: Ctrl+d / Ctrl+u
      if (hasMod && !e.altKey) {
        if (e.key.toLowerCase() === "d" && container) {
          e.preventDefault();
          container.scrollBy({ top: Math.round(container.clientHeight * 0.5), behavior: "smooth" });
          return;
        }
        if (e.key.toLowerCase() === "u" && container) {
          e.preventDefault();
          container.scrollBy({ top: -Math.round(container.clientHeight * 0.5), behavior: "smooth" });
          return;
        }
        return;
      }

      if (e.altKey) return;

      const scrollStep = 140;

      // Vim j / k and ArrowDown / ArrowUp -> scroll vertically inside the page
      if (e.key === "j" || e.key === "ArrowDown") {
        if (container) {
          e.preventDefault();
          container.scrollBy({ top: scrollStep });
        }
        return;
      }
      if (e.key === "k" || e.key === "ArrowUp") {
        if (container) {
          e.preventDefault();
          container.scrollBy({ top: -scrollStep });
        }
        return;
      }

      // Vim H / L (Shift+h / Shift+l) -> always previous / next page
      if (e.key === "H") {
        e.preventDefault();
        prevPage();
        return;
      }
      if (e.key === "L") {
        e.preventDefault();
        nextPage();
        return;
      }

      // Vim h / l -> pan horizontally when zoomed in, otherwise previous / next page
      if (e.key === "h") {
        e.preventDefault();
        if (container && container.scrollWidth > container.clientWidth + 4 && container.scrollLeft > 2) {
          container.scrollBy({ left: -scrollStep });
        } else {
          prevPage();
        }
        return;
      }
      if (e.key === "l") {
        e.preventDefault();
        if (
          container &&
          container.scrollWidth > container.clientWidth + 4 &&
          container.scrollLeft + container.clientWidth < container.scrollWidth - 2
        ) {
          container.scrollBy({ left: scrollStep });
        } else {
          nextPage();
        }
        return;
      }

      // Vim gg (double-tap g) -> top of page, or first page if already at top
      if (e.key === "g") {
        const now = Date.now();
        if (now - lastGKeyTimeRef.current < 450) {
          lastGKeyTimeRef.current = 0;
          e.preventDefault();
          if (container && container.scrollTop > 10) {
            container.scrollTo({ top: 0, behavior: "smooth" });
          } else {
            goToPage(0);
          }
        } else {
          lastGKeyTimeRef.current = now;
        }
        return;
      }

      // Vim G -> jump to last page
      if (e.key === "G") {
        e.preventDefault();
        if (totalPages > 0) {
          goToPage(totalPages - 1);
        }
        return;
      }

      if (e.key === "ArrowRight" || e.key === "d" || e.key === "D" || e.key === "PageDown") {
        e.preventDefault();
        nextPage();
      } else if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A" || e.key === "PageUp") {
        e.preventDefault();
        prevPage();
      } else if (e.key === " ") {
        e.preventDefault();
        if (e.shiftKey) prevPage();
        else nextPage();
      } else if (e.key === "w" || e.key === "W") {
        setFitMode("fit-width");
        setZoom(1.0);
      } else if (e.key === "f" || e.key === "F") {
        setFitMode("fit-height");
        setZoom(1.0);
      } else if (e.key === "c" || e.key === "C") {
        setCropMode(true);
        setCropRect(null);
        setPopoverAnchor(null);
      } else if (e.key === "t" || e.key === "T") {
        setHudVisible((v) => !v);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [cropMode, cropRect, closeReader, nextPage, prevPage, goToPage, totalPages, applyZoom]);

  // Panning handlers (when not in cropMode)
  const handleViewportMouseDown = (e: React.MouseEvent) => {
    if (cropMode || e.button !== 0) return;
    const el = containerRef.current;
    if (!el) return;
    panStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
      moved: false,
    };
    setIsPanning(true);
  };

  const handleViewportMouseMove = (e: React.MouseEvent) => {
    if (!panStateRef.current.active || !containerRef.current) return;
    const dx = e.clientX - panStateRef.current.startX;
    const dy = e.clientY - panStateRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      panStateRef.current.moved = true;
    }
    containerRef.current.scrollLeft = panStateRef.current.scrollLeft - dx;
    containerRef.current.scrollTop = panStateRef.current.scrollTop - dy;
  };

  const handleViewportMouseUp = () => {
    if (panStateRef.current.active) {
      panStateRef.current.active = false;
      setIsPanning(false);
    }
  };

  // Crop marquee handlers on the page surface
  const getNormalizedCoords = (clientX: number, clientY: number) => {
    const surface = pageSurfaceRef.current;
    if (!surface) return { x: 0, y: 0 };
    const rect = surface.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    return { x, y };
  };

  const handleCropMouseDown = (e: React.MouseEvent) => {
    if (!cropMode || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const pt = getNormalizedCoords(e.clientX, e.clientY);
    setDragCropStart(pt);
    setCropRect({ x: pt.x, y: pt.y, width: 0, height: 0 });
    setPopoverAnchor(null);
  };

  const handleCropMouseMove = (e: React.MouseEvent) => {
    if (!cropMode || !dragCropStart) return;
    e.stopPropagation();
    const cur = getNormalizedCoords(e.clientX, e.clientY);
    const x = Math.min(dragCropStart.x, cur.x);
    const y = Math.min(dragCropStart.y, cur.y);
    const width = Math.abs(cur.x - dragCropStart.x);
    const height = Math.abs(cur.y - dragCropStart.y);
    setCropRect({ x, y, width, height });
  };

  const handleCropMouseUp = (e: React.MouseEvent) => {
    if (!cropMode || !dragCropStart) return;
    e.stopPropagation();
    setDragCropStart(null);
    if (cropRect && cropRect.width * displayW >= 12 && cropRect.height * displayH >= 12) {
      setPopoverAnchor({ x: e.clientX, y: e.clientY });
    } else {
      setCropRect(null);
      setPopoverAnchor(null);
    }
  };

  const handleConfirmSavePanel = async (opts: {
    subfolder: string;
    label: string;
    customBaseDir?: string;
  }) => {
    if (!cropRect) return;
    setSavingPanel(true);
    try {
      if (isPdf) {
        const doc = pdfDocRef.current;
        if (!doc) throw new Error("PDF document not loaded");
        const page = await doc.getPage(pageIndex + 1);
        const hiVp = page.getViewport({ scale: 3.0 });

        const fullCanvas = document.createElement("canvas");
        fullCanvas.width = Math.max(1, Math.round(hiVp.width));
        fullCanvas.height = Math.max(1, Math.round(hiVp.height));
        const fullCtx = fullCanvas.getContext("2d");
        if (!fullCtx) throw new Error("Could not create canvas context");
        await page.render({ canvas: fullCanvas, canvasContext: fullCtx, viewport: hiVp }).promise;

        const sx = Math.round(cropRect.x * fullCanvas.width);
        const sy = Math.round(cropRect.y * fullCanvas.height);
        const sw = Math.max(1, Math.round(cropRect.width * fullCanvas.width));
        const sh = Math.max(1, Math.round(cropRect.height * fullCanvas.height));

        const cropCanvas = document.createElement("canvas");
        cropCanvas.width = sw;
        cropCanvas.height = sh;
        const cropCtx = cropCanvas.getContext("2d");
        if (!cropCtx) throw new Error("Could not create crop canvas");
        cropCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

        const pngBase64 = cropCanvas.toDataURL("image/png");
        const saved = await api.savePdfPanel({
          comicId: comic.id,
          pageNumber: pageIndex + 1,
          pngBase64,
          subfolder: opts.subfolder,
          label: opts.label,
          customBaseDir: opts.customBaseDir,
        });
        notify(`Panel saved to ${saved.filePath}`, "success");
      } else {
        const saved = await api.saveArchivePanel({
          comicId: comic.id,
          pageIndex,
          x: cropRect.x,
          y: cropRect.y,
          width: cropRect.width,
          height: cropRect.height,
          subfolder: opts.subfolder,
          label: opts.label,
          customBaseDir: opts.customBaseDir,
        });
        notify(`Panel saved to ${saved.filePath}`, "success");
      }

      setCropMode(false);
      setCropRect(null);
      setPopoverAnchor(null);
    } catch (err) {
      notify(`Failed to save panel: ${String(err)}`, "error");
    } finally {
      setSavingPanel(false);
    }
  };

  const handlePickSingleBg = async () => {
    setShowSingleBgMenu(false);
    const selected = await openDialog({
      multiple: false,
      directory: false,
      title: "Select Default Reader Background for Single Issues",
      filters: [
        {
          name: "Images",
          extensions: ["png", "jpg", "jpeg", "webp", "bmp", "avif"],
        },
      ],
    });
    if (typeof selected === "string" && selected) {
      try {
        await api.updateSettings({
          ...settings,
          singleIssueBgImage: selected,
        });
        await refreshSettings();
        bumpBgBust();
        notify("Updated Single Issue reader background", "success");
      } catch (err) {
        notify(`Failed to set background: ${String(err)}`, "error");
      }
    }
  };

  const handleClearSingleBg = async () => {
    setShowSingleBgMenu(false);
    try {
      await api.updateSettings({
        ...settings,
        singleIssueBgImage: "",
      });
      await refreshSettings();
      bumpBgBust();
      notify("Background cleared — using pure black", "info");
    } catch (err) {
      notify(`Failed to clear background: ${String(err)}`, "error");
    }
  };

  return (
    <div className="fixed inset-0 z-40 bg-black flex flex-col select-none">
      {/* Blurred Reader Background (pure black when none selected) */}
      {readerBgUrl && !bgLoadError && (
        <div className="pointer-events-none fixed inset-0 overflow-hidden z-0">
          <img
            src={readerBgUrl}
            alt=""
            onError={() => setBgLoadError(true)}
            style={{ filter: `blur(${settings.readerBgBlur}px)` }}
            className="w-full h-full object-cover scale-110"
          />
          <div className="absolute inset-0 bg-black/45" />
        </div>
      )}

      {/* Top HUD */}
      {hudVisible && (
        <header className="h-13 px-4 bg-black/70 border-b border-zinc-800/80 backdrop-blur-md flex items-center justify-between gap-3 shrink-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={closeReader}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors shrink-0"
              title="Back to Library (Esc)"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
            <div className="h-4 w-px bg-zinc-800 shrink-0" />
            <h2
              className="text-xs font-semibold text-zinc-100 truncate"
              title={comic.title}
            >
              {comic.title}
            </h2>
          </div>

          {/* Center controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Fit modes */}
            <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
              <button
                onClick={() => {
                  setFitMode("fit-width");
                  setZoom(1.0);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  fitMode === "fit-width"
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-200"
                }`}
                title="Fit Width (W)"
              >
                <MoveHorizontal className="w-3.5 h-3.5" />
                Width
              </button>
              <button
                onClick={() => {
                  setFitMode("fit-height");
                  setZoom(1.0);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  fitMode === "fit-height"
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-200"
                }`}
                title="Fit Height (F)"
              >
                <MoveVertical className="w-3.5 h-3.5" />
                Height
              </button>
            </div>

            {/* Zoom controls */}
            <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
              <button
                onClick={() => applyZoom(zoom / 1.15)}
                className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-md hover:bg-zinc-800"
                title="Zoom Out (-)"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setZoom(1.0)}
                className="px-2 text-[11px] font-mono text-zinc-300 hover:text-white min-w-[48px] text-center"
                title="Reset Zoom (0) · Tip: Ctrl + Wheel"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                onClick={() => applyZoom(zoom * 1.15)}
                className="p-1.5 text-zinc-400 hover:text-zinc-100 rounded-md hover:bg-zinc-800"
                title="Zoom In (+)"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Favorite toggle inside reader */}
            <button
              onClick={async () => {
                try {
                  const updated = await api.toggleFavorite(comic.id);
                  updateActiveComic(updated);
                  notify(
                    updated.isFavorite
                      ? "Added to Favorites"
                      : "Removed from Favorites",
                    "info"
                  );
                } catch (err) {
                  notify(`Failed to toggle favorite: ${String(err)}`, "error");
                }
              }}
              className={`p-1.5 rounded-lg border transition-colors ${
                comic.isFavorite
                  ? "bg-amber-500/15 border-amber-400/40 text-amber-400"
                  : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-amber-300 hover:bg-zinc-800"
              }`}
              title={
                comic.isFavorite ? "Remove from Favorites" : "Add to Favorites"
              }
            >
              <Star
                className={`w-3.5 h-3.5 ${
                  comic.isFavorite ? "fill-amber-400" : ""
                }`}
              />
            </button>

            {/* Reader Background quick button */}
            <div className="relative">
              <button
                onClick={() => {
                  if (activeLibrary) {
                    setShowLibBgModal(true);
                  } else if (settings.singleIssueBgImage) {
                    setShowSingleBgMenu((v) => !v);
                  } else {
                    void handlePickSingleBg();
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  readerBgUrl
                    ? "bg-accent-soft border-accent-border text-accent-text hover:opacity-90"
                    : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-800"
                }`}
                title={
                  activeLibrary
                    ? `Configure reader background for "${activeLibrary.name}"`
                    : "Configure default reader background for Single Issues"
                }
              >
                <ImageIcon className="w-3.5 h-3.5" />
                BG
              </button>

              {showSingleBgMenu && !activeLibrary && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowSingleBgMenu(false)}
                  />
                  <div className="absolute right-0 top-full mt-1.5 z-50 w-44 bg-zinc-900 border border-zinc-700 rounded-lg shadow-2xl py-1 text-xs">
                    <button
                      onClick={() => void handlePickSingleBg()}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-accent-text" />
                      Change Image
                    </button>
                    <button
                      onClick={() => void handleClearSingleBg()}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-rose-400 hover:bg-zinc-800"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear (Pure Black)
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Crop Panel toggle */}
            <button
              onClick={() => {
                setCropMode((m) => !m);
                setCropRect(null);
                setPopoverAnchor(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                cropMode
                  ? "bg-accent border-accent text-accent-fg"
                  : "bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-800"
              }`}
              title="Capture & Save Specific Panel (C)"
            >
              <Crop className="w-3.5 h-3.5" />
              Save Panel
            </button>

            <button
              onClick={() => setHudVisible(false)}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800"
              title="Hide toolbar (T)"
            >
              <EyeOff className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {/* Floating show HUD button when hidden */}
      {!hudVisible && (
        <button
          onClick={() => setHudVisible(true)}
          className="fixed top-3 right-3 z-30 p-2 rounded-lg bg-zinc-900/80 border border-zinc-800 text-zinc-400 hover:text-zinc-100 backdrop-blur-md"
          title="Show toolbar (T)"
        >
          <Eye className="w-4 h-4" />
        </button>
      )}

      {/* Crop mode hint banner */}
      {cropMode && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-full bg-accent text-accent-fg text-xs font-medium shadow-xl backdrop-blur-md flex items-center gap-2">
          <Crop className="w-3.5 h-3.5" />
          <span>Drag over any panel on the page to capture it · Esc to cancel</span>
        </div>
      )}

      {/* Scrollable reading canvas */}
      <div
        ref={containerRef}
        onMouseDown={handleViewportMouseDown}
        onMouseMove={handleViewportMouseMove}
        onMouseUp={handleViewportMouseUp}
        onMouseLeave={handleViewportMouseUp}
        className={`flex-1 overflow-auto relative z-10 flex ${
          cropMode
            ? "cursor-crosshair"
            : isPanning
            ? "cursor-grabbing"
            : zoom > 1.02
            ? "cursor-grab"
            : "cursor-default"
        }`}
      >
        <div className="m-auto p-4 flex items-center justify-center min-w-full min-h-full">
          {errorMsg ? (
            <div className="text-center max-w-md bg-zinc-900 border border-zinc-800 rounded-xl p-6">
              <p className="text-sm text-rose-400 font-medium">{errorMsg}</p>
              <button
                onClick={closeReader}
                className="mt-4 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs rounded-lg"
              >
                Return to Library
              </button>
            </div>
          ) : (
            <div
              ref={pageSurfaceRef}
              onMouseDown={cropMode ? handleCropMouseDown : undefined}
              onMouseMove={cropMode ? handleCropMouseMove : undefined}
              onMouseUp={cropMode ? handleCropMouseUp : undefined}
              style={{ width: displayW, height: displayH }}
              className="relative bg-zinc-950 shadow-2xl shadow-black/80 shrink-0"
            >
              {isPdf ? (
                <canvas
                  ref={pdfCanvasRef}
                  style={{ width: displayW, height: displayH }}
                  className="block w-full h-full"
                />
              ) : (
                <img
                  key={`${comic.id}-${pageIndex}`}
                  src={pageUrl(comic.id, pageIndex)}
                  alt={`Page ${pageIndex + 1}`}
                  draggable={false}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                      setNaturalSize({
                        w: img.naturalWidth,
                        h: img.naturalHeight,
                      });
                    }
                    setLoadingPage(false);
                  }}
                  onError={() => {
                    setErrorMsg("Could not load this page image.");
                    setLoadingPage(false);
                  }}
                  className="block w-full h-full object-contain pointer-events-none"
                />
              )}

              {loadingPage && (
                <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/60">
                  <div className="w-7 h-7 rounded-full border-2 border-zinc-700 border-t-accent animate-spin" />
                </div>
              )}

              {/* Crop overlay */}
              {cropMode && (
                <div className="absolute inset-0 z-20 bg-black/35">
                  {cropRect && cropRect.width > 0 && cropRect.height > 0 && (
                    <div
                      style={{
                        left: `${cropRect.x * 100}%`,
                        top: `${cropRect.y * 100}%`,
                        width: `${cropRect.width * 100}%`,
                        height: `${cropRect.height * 100}%`,
                      }}
                      className="absolute border-2 border-accent bg-accent-soft shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] pointer-events-none"
                    >
                      <span className="absolute -top-6 left-0 px-1.5 py-0.5 rounded bg-accent text-[10px] font-mono text-accent-fg whitespace-nowrap">
                        {Math.round(cropRect.width * naturalSize.w)} ×{" "}
                        {Math.round(cropRect.height * naturalSize.h)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Side page-turn arrows (hidden in crop mode) */}
      {!cropMode && totalPages > 1 && (
        <>
          <button
            onClick={prevPage}
            disabled={pageIndex <= 0}
            className="fixed left-4 top-1/2 -translate-y-1/2 z-20 p-2.5 rounded-full bg-zinc-900/75 hover:bg-zinc-800 border border-zinc-800/80 text-zinc-300 hover:text-white disabled:opacity-20 disabled:pointer-events-none backdrop-blur-md transition-all"
            title="Previous Page (Left Arrow)"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <button
            onClick={nextPage}
            disabled={pageIndex >= totalPages - 1}
            className="fixed right-4 top-1/2 -translate-y-1/2 z-20 p-2.5 rounded-full bg-zinc-900/75 hover:bg-zinc-800 border border-zinc-800/80 text-zinc-300 hover:text-white disabled:opacity-20 disabled:pointer-events-none backdrop-blur-md transition-all"
            title="Next Page (Right Arrow)"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </>
      )}

      {/* Bottom page scrubber */}
      {hudVisible && totalPages > 0 && (
        <footer className="h-11 px-6 bg-black/70 border-t border-zinc-800/80 backdrop-blur-md flex items-center gap-4 shrink-0 z-30">
          <span className="text-[11px] font-mono text-zinc-400 min-w-[78px]">
            Page {pageIndex + 1} / {totalPages}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0, totalPages - 1)}
            value={pageIndex}
            onChange={(e) => goToPage(Number(e.target.value))}
            className="flex-1 accent-accent h-1 bg-zinc-800 rounded-lg cursor-pointer"
          />
          <span className="text-[11px] text-zinc-500 hidden sm:inline">
            h/j/k/l Vim nav · Ctrl +/- or Pinch to zoom · C to save panel
          </span>
          <button
            onClick={() => {
              setFitMode(fitMode === "fit-width" ? "fit-height" : "fit-width");
              setZoom(1.0);
            }}
            className="p-1 text-zinc-500 hover:text-zinc-200"
            title="Toggle Fit Width / Fit Height"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </footer>
      )}

      {/* Quick Popover when a panel selection is finalized */}
      {cropMode && cropRect && popoverAnchor && (
        <PanelCropPopover
          comicTitle={comic.title}
          pageNumber={pageIndex + 1}
          anchorX={popoverAnchor.x}
          anchorY={popoverAnchor.y}
          saving={savingPanel}
          onConfirm={(opts) => void handleConfirmSavePanel(opts)}
          onCancel={() => {
            setCropRect(null);
            setPopoverAnchor(null);
          }}
        />
      )}
      {/* Library background picker right from inside the reader */}
      {showLibBgModal && activeLibrary && (
        <LibraryBackgroundModal
          library={activeLibrary}
          onClose={() => setShowLibBgModal(false)}
        />
      )}
    </div>
  );
}
