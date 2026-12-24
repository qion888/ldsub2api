import {TidemarkLogo} from './TidemarkLogo.jsx';
import './tidemarkKeel.css';

// TIDEMARK · 2026-12-20. A quiet keel mark: identity at the end of a workspace,
// never fixed, never interactive, and never part of the business reading order.
export default function TidemarkKeel() {
  return <footer className="tm-keel" aria-hidden="true">
    <span className="tm-keel-rule" />
    <span className="tm-keel-mark"><TidemarkLogo size={17}/><span className="tm-keel-word">TIDEMARK</span></span>
    <span className="tm-keel-axis"><i/><i/><i/></span>
    <span className="tm-keel-rule tm-keel-rule--right" />
  </footer>;
}
