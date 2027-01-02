import { useRef } from 'react';
import { ButtonBase } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';

import { hidden } from './hidden';

/** The "+" tile after an item's photos (phone-one-thing.png): one more photo of it, kept and read. */
export function AddPhotoTile({ disabled, onFile }: { disabled: boolean; onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <ButtonBase
        focusRipple
        aria-label="Add a photo of this item"
        disabled={disabled}
        onClick={() => input.current?.click()}
        sx={{
          width: 64,
          height: 64,
          flexShrink: 0,
          borderRadius: '14px',
          border: '1px dashed',
          borderColor: 'text.secondary',
          opacity: disabled ? 0.5 : 1,
          '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main' },
        }}
      >
        <AddIcon />
      </ButtonBase>
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Choose a photo of this item"
        tabIndex={-1}
        style={hidden}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // The same file chosen again is a new try.
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
    </>
  );
}
