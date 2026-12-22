import React, {useState} from 'react';
import {Package} from './AtlasGlyphs.jsx';

export default function ProductImage({item, size = 'normal'}) {
  const [failed, setFailed] = useState(null);
  if (!item?.latest?.image || failed === item.latest.image) {
    return <div className={`product-image fallback ${size}`}><Package size={size === 'large' ? 30 : 19}/></div>;
  }
  return <img className={`product-image ${size}`} src={item.latest.image} alt="" onError={() => setFailed(item.latest.image)}/>;
}
