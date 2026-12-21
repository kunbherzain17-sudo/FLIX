import React from 'react';
import { CheckCircle2, Info, AlertCircle, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  type?: 'success' | 'info' | 'warning';
  title: string;
  description?: string;
}

interface ToastProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export const Toast: React.FC<ToastProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-20 md:bottom-6 left-4 right-4 md:left-auto md:right-6 z-[100] flex flex-col gap-2 pointer-events-none md:max-w-sm md:w-full">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-start gap-3 p-4 bg-[#151518]/95 border border-white/10 backdrop-blur-md text-white shadow-2xl rounded-xl animate-fade-in transition-all"
        >
          {toast.type === 'success' && <CheckCircle2 className="w-5 h-5 text-[#46d369] shrink-0 mt-0.5" />}
          {toast.type === 'warning' && <AlertCircle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />}
          {(!toast.type || toast.type === 'info') && <Info className="w-5 h-5 text-white shrink-0 mt-0.5" />}

          <div className="flex-1 text-sm">
            <p className="font-semibold text-white tracking-wide">{toast.title}</p>
            {toast.description && (
              <p className="text-xs text-[#b3b3b3] mt-0.5">{toast.description}</p>
            )}
          </div>

          <button
            onClick={() => onDismiss(toast.id)}
            className="text-[#808080] hover:text-white transition-colors p-1 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
