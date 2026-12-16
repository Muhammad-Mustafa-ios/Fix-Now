import React, { useId, useRef, useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { processImageUpload } from '../utils/imageUpload';
import { UserAvatar } from './UserAvatar';

interface ProfilePictureUploaderProps {
  name: string;
  imageUrl?: string;
  onChange: (dataUrl: string | null) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

export const ProfilePictureUploader: React.FC<ProfilePictureUploaderProps> = ({
  name,
  imageUrl,
  onChange,
  title = 'Profile Picture',
  subtitle = 'Upload a clear headshot (JPG, PNG, or WebP).',
  compact = false,
}) => {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setBusy(true);
    const result = await processImageUpload(file, { maxDimension: 360, quality: 0.82 });
    setBusy(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    if (result.dataUrl) {
      onChange(result.dataUrl);
    }
  };

  return (
    <div
      className={`${
        compact
          ? 'p-3.5 rounded-2xl fixnow-mint-glass'
          : 'fixnow-glass-card rounded-2xl p-5 sm:p-6'
      } space-y-3`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <UserAvatar
            name={name || 'FixNow User'}
            imageUrl={imageUrl}
            size={compact ? 'lg' : 'xl'}
          />
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold text-[#0B1B36]">{title}</h3>
            <p className="text-xs text-slate-500 font-normal mt-0.5 leading-relaxed">{subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
          <input
            id={inputId}
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => void handleFileChange(e)}
            className="sr-only"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center gap-1.5 min-h-[40px]"
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            <span>{busy ? 'Processing...' : imageUrl ? 'Change Photo' : 'Upload Photo'}</span>
          </button>

          {imageUrl && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setError(null);
                onChange(null);
              }}
              className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-[#0D3B20] text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 min-h-[40px] transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span>Remove</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
          {error}
        </p>
      )}
    </div>
  );
};
