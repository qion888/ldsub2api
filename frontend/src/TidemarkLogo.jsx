import React from 'react';
import sail from './tidemark.svg?no-inline';

// One master for the favicon and the two brand lockups. The foil inherits the local accent.
export function TidemarkLogo({size = 44}) {
  return <svg viewBox="0 0 64 64" width={size} height={size} fill="none" aria-hidden="true" focusable="false">
    <use href={`${sail}#sail`}/>
  </svg>;
}
