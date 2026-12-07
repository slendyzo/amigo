"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, Pause, Play, RotateCcw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Modal } from "@/components/ui/modal";
import type { WrappedSummary } from "@/lib/amigo-wrapped";
import { Scene } from "./scene";
import styles from "./wrapped.module.css";

const EASE = [0.16, 1, 0.3, 1] as const;

export default function Player({ summary, onClose }: { summary: WrappedSummary; onClose: (add?: boolean) => void }) {
  const t = useTranslations("wrapped");
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [play, setPlay] = useState<boolean | null>(null);
  const [foreground, setForeground] = useState(false);
  const [closing, setClosing] = useState<"close" | "add" | null>(null);
  const startTouch = useRef<{ x: number; y: number } | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const { stories, edition } = summary;
  const story = stories[index];
  const last = index === stories.length - 1;
  const autoplay = play ?? !reduced;
  const running = autoplay && foreground && !closing;
  const next = () => setIndex(i => Math.min(i + 1, stories.length - 1));
  const previous = () => setIndex(i => Math.max(i - 1, 0));
  const step = t("step", { index: index + 1, total: stories.length });
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (!active?.closest('[role="dialog"]') || active.matches(":disabled")) {
      closeButton.current?.focus({ preventScroll: true });
    }
  }, [index]);
  useEffect(() => {
    const update = () => setForeground(document.visibilityState === "visible" && document.hasFocus());
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);

  return <Modal isOpen ariaLabel={t("title", { year: edition.year })} variant="dialog" className={styles.panel}
    onClose={() => setClosing("close")}>
    <motion.div className={styles.player} data-story={story}
      animate={{ opacity: closing ? 0 : 1 }} transition={{ duration: reduced ? 0 : 0.2 }}
      onAnimationComplete={() => { if (closing) onClose(closing === "add"); }}
      onKeyDown={event => {
        if (event.key === "Escape" || event.key === "Tab") return;
        event.stopPropagation();
        if (event.target instanceof HTMLSelectElement) return;
        if (event.key === "ArrowRight") { event.preventDefault(); next(); }
        if (event.key === "ArrowLeft") { event.preventDefault(); previous(); }
        if (event.key.toLowerCase() === "p" && !last) setPlay(!autoplay);
      }}
      onTouchStart={event => {
        event.stopPropagation();
        const touch = event.touches[0];
        startTouch.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
      }}
      onTouchMove={event => event.stopPropagation()}
      onTouchCancel={() => { startTouch.current = null; }}
      onTouchEnd={event => {
        event.stopPropagation();
        const start = startTouch.current;
        startTouch.current = null;
        if (!start || event.target instanceof HTMLSelectElement) return;
        const dx = event.changedTouches[0].clientX - start.x;
        const dy = event.changedTouches[0].clientY - start.y;
        if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.5) dx < 0 ? next() : previous();
      }}>
      <header className={styles.header}>
        <div className={styles.progress} role="img" aria-label={step}>
          {stories.map((key, i) => <span key={key} data-active={i === index} data-filled={i < index || (last && i === index)}>
            {i === index && !last && <i key={index} onAnimationEnd={next}
              style={{ animationPlayState: running ? "running" : "paused" }} />}
          </span>)}
        </div>
        <div className={styles.toolbar}>
          <div className={styles.imprint}>Amigo Wrapped</div>
          {!last && <button className={styles.iconButton} aria-label={t(autoplay ? "pause" : "resume")}
            onClick={() => setPlay(!autoplay)}>{autoplay ? <Pause /> : <Play />}</button>}
          <button ref={closeButton} autoFocus className={styles.iconButton} aria-label={t("close")} onClick={() => setClosing("close")}><X /></button>
        </div>
      </header>
      <div className={styles.stage} aria-live={autoplay ? "off" : "polite"}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={story} className={styles.page} initial={reduced ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduced ? 0 : -8 }}
            transition={{ duration: reduced ? 0 : 0.24, ease: EASE }}>
            <Scene summary={summary} story={story} onInspect={() => setPlay(false)} />
          </motion.div>
        </AnimatePresence>
      </div>
      <footer className={styles.footer}>
        {story !== "empty" && <button className={styles.iconButton} aria-label={t("previous")} disabled={!index}
          onClick={previous}><ArrowLeft /></button>}
        <span className={styles.counter} aria-hidden="true">{String(index + 1).padStart(2, "0")} / {String(stories.length).padStart(2, "0")}</span>
        {story === "closing" && <button className={styles.replay} onClick={() => setIndex(0)}><RotateCcw size={15} />{t("again")}</button>}
        <button className={styles.pill} onClick={() => last ? setClosing(story === "empty" ? "add" : "close") : next()}>
          {t(story === "empty" ? "add" : last ? "done" : "next")}{!last && <ArrowRight size={16} />}
        </button>
      </footer>
    </motion.div>
  </Modal>;
}
