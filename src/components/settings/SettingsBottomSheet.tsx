import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { X } from "lucide-react";

interface SettingsBottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

export const SettingsBottomSheet: React.FC<SettingsBottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  children,
}) => {
  // Lock body scroll & support Escape key when open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          key="settings-sheet-portal"
          className="fixed inset-0 z-[250] flex items-end md:items-center justify-center md:p-4"
        >
          {/* Backdrop */}
          <motion.div
            key="backdrop"
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
          />

          {/* Scroll-safe Sheet / Modal */}
          <motion.div
            key="sheet"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="relative z-10 w-full md:max-w-lg rounded-t-3xl md:rounded-3xl flex flex-col max-h-[85dvh] overflow-hidden"
            style={{
              background: "rgba(14,14,16,0.99)",
              border: "1px solid rgba(255,255,255,0.10)",
              boxShadow: "0 -12px 48px rgba(0,0,0,0.8)",
            }}
            initial={{ y: "100%", opacity: 0.5 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0.5 }}
            transition={{ type: "spring", stiffness: 380, damping: 38 }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag handle bar (mobile) */}
            <div className="flex justify-center pt-3 pb-1 shrink-0 md:hidden">
              <div
                className="w-10 h-1 rounded-full"
                style={{ background: "rgba(255,255,255,0.18)" }}
              />
            </div>

            {/* Sticky Header */}
            <div
              className="flex items-center justify-between px-5 py-3.5 border-b shrink-0"
              style={{ borderColor: "rgba(255,255,255,0.07)" }}
            >
              <h2
                className="text-base font-semibold text-white truncate pr-3"
                style={{ fontFamily: "'Outfit', sans-serif", letterSpacing: "0.01em" }}
              >
                {title}
              </h2>
              <button
                type="button"
                aria-label={`Close ${title}`}
                onClick={onClose}
                className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 hover:bg-white/15 active:scale-90 transition-all cursor-pointer"
                style={{ background: "rgba(255,255,255,0.08)" }}
              >
                <X className="w-4 h-4 text-white/75" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4"
              style={{
                paddingBottom: "max(24px, env(safe-area-inset-bottom, 24px))",
                WebkitOverflowScrolling: "touch",
              }}
            >
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
