import React, {useEffect, useId, useRef, useState, useSyncExternalStore} from 'react';
import {AtlasCharge, AtlasSwitch} from './AtlasActions.jsx';
import {Play} from './AtlasGlyphs.jsx';
import {getTaskSoundPreference, previewTaskSound, setTaskSoundEnabled, subscribeTaskSound} from './taskSounds.js';

// A browser-local preference, deliberately outside the server policy draft.
export default function TaskSoundSettings() {
  const preference = useSyncExternalStore(subscribeTaskSound,getTaskSoundPreference,getTaskSoundPreference);
  const [feedback,setFeedback] = useState('');
  const [testing,setTesting] = useState(false);
  const active = useRef(true);
  const description = useId();
  useEffect(() => { active.current = true; return () => { active.current = false; }; },[]);
  async function audition() {
    setTesting(true);
    const played = await previewTaskSound();
    if (active.current) {
      setFeedback(played ? '已播放完成提示音' : '暂时无法播放，请检查浏览器音频权限或设备输出');
      setTesting(false);
    }
  }
  return <div className="ls-policy-row ls-task-sound" role="group" aria-label="任务完成音效设置" aria-describedby={description}>
    <div className="ls-task-sound-copy">
      <strong>任务完成音效</strong>
      <small id={description}>导入、登录、复活与导出完成时提醒；仅本机，立即生效</small>
      {!preference.persisted && <small role="status">偏好暂时无法保存，当前会话仍可使用</small>}
      <small className="ls-task-sound-feedback" role="status">{feedback}</small>
    </div>
    <AtlasCharge className="ls-task-sound-preview" loading={testing} onClick={audition} aria-label="试听任务完成音效"><Play size={14}/>试听</AtlasCharge>
    <AtlasSwitch label="任务完成音效" checked={preference.enabled}
      onChange={enabled => { setTaskSoundEnabled(enabled); setFeedback(''); }}/>
  </div>;
}
