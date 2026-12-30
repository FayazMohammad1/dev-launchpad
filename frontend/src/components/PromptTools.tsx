import { useRef, useState } from 'react';
import { ImagePlus, Sparkles, X } from 'lucide-react';
import { Modal } from './Versions';
import { api } from '../lib/account';
import { messageFor } from '../lib/errors';

async function screenshot(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10000000)
    throw new Error('Choose a PNG, JPEG or WebP up to 10 MB.');
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const image = canvas.toDataURL('image/jpeg', 0.82);
  if (image.length > 1400000) throw new Error('Crop this screenshot and try again.');
  return image;
}
type Props = {
  value: string;
  setValue: (v: string) => void;
  image?: string;
  setImage: (v: string) => void;
  owner?: string;
  login?: () => void;
  disabled: boolean;
  busy: (b: boolean) => void;
};
export function PromptTools({ value, setValue, image, setImage, owner, login, disabled, busy }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [candidate, edit] = useState<string | null>(null);
  const [working, setWorking] = useState('');
  async function run(file?: File) {
    if (!owner && !file) return login?.();
    setWorking(file ? 'Attaching…' : 'Enhancing…');
    busy(true);
    setError('');
    try {
      if (file) setImage(await screenshot(file));
      else edit((await api<{ prompt: string }>('/enhance', { prompt: value }, owner)).prompt);
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setWorking('');
      busy(false);
    }
  }
  return (
    <div className="prompt-tools">
      <input
        hidden
        type="file"
        ref={picker}
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void run(file);
          e.target.value = '';
        }}
      />
      {image ? (
        <button className="btn" disabled={disabled} title="Remove screenshot" onClick={() => setImage('')}>
          <img src={image} alt="Attached screenshot" />
          <X />
        </button>
      ) : (
        <button
          className="btn"
          disabled={disabled}
          title="Attach screenshot"
          onClick={() => picker.current?.click()}
        >
          <ImagePlus />
          Screenshot
        </button>
      )}
      <button className="btn" disabled={disabled || !value.trim()} onClick={() => run()}>
        <Sparkles />
        {working || 'Enhance'}
      </button>
      {error && <small role="alert">{error}</small>}
      {candidate !== null && (
        <Modal title="Review enhanced prompt" close={() => edit(null)}>
          <textarea aria-label="Enhanced prompt" value={candidate} onChange={(e) => edit(e.target.value)} />
          <div className="row">
            <button className="btn" onClick={() => edit(null)}>
              Keep original
            </button>
            <button
              className="btn primary push"
              disabled={!candidate.trim()}
              onClick={() => {
                setValue(candidate.trim());
                edit(null);
              }}
            >
              Use prompt
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
