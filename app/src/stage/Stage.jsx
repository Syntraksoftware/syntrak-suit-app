// React wrapper for the 3D stage. The stage reads the newest pose itself every frame (getPose),
// so the page never re-renders for the 20 Hz pose stream.
import { useEffect, useRef } from 'react';
import { createStage } from './stage.js';
import { notMeasured, hiddenBones } from './proxy.js';
import { getPose, getSensors } from '../useSuit.js';

export default function Stage({ view = 'front', show = 'skin', className = 'stage3d' }) {
  const el = useRef(null), stage = useRef(null);
  useEffect(() => {
    stage.current = createStage(el.current, { getPose, getHidden: () => hiddenBones(notMeasured(getPose()?.cur, getSensors())) });
    return () => { stage.current.dispose(); stage.current = null; };
  }, []);
  useEffect(() => { stage.current?.setView(view); }, [view]);
  useEffect(() => { stage.current?.setShow(show); }, [show]);
  return <div ref={el} className={className} />;
}
