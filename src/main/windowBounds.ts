import { BrowserWindow,screen,type Rectangle } from 'electron';

export function fitWindowBounds(bounds:Rectangle,area:Rectangle):Rectangle {
  const width=Math.min(bounds.width,area.width),height=Math.min(bounds.height,area.height);
  return {x:Math.max(area.x,Math.min(bounds.x,area.x+area.width-width)),
    y:Math.max(area.y,Math.min(bounds.y,area.y+area.height-height)),width,height};
}

/** Native windows may straddle displays while being dragged. Clamp only on restore or topology changes. */
export function movableWindowBounds(width:number,height:number,minWidth:number,minHeight:number,parent:BrowserWindow|null,saved?:Rectangle) {
  const initial=screenWindowBounds(width,height,minWidth,minHeight,parent);
  const area=screen.getDisplayMatching(saved??initial).workArea;
  const minimum={minWidth:Math.min(minWidth,area.width),minHeight:Math.min(minHeight,area.height)};
  return {...fitWindowBounds(saved??initial,area),...minimum};
}

export function recoverMovableWindow(win:BrowserWindow,minimumWidth:number,minimumHeight:number,save:(bounds:Rectangle)=>void) {
  const recover=()=>{
    if(win.isDestroyed())return;
    const bounds=win.getNormalBounds(),area=screen.getDisplayMatching(bounds).workArea;
    win.setMinimumSize(Math.min(minimumWidth,area.width),Math.min(minimumHeight,area.height));
    if(!win.isMaximized()&&!win.isMinimized()&&!win.isFullScreen())win.setBounds(fitWindowBounds(bounds,area));
  };
  screen.on('display-removed',recover);
  screen.on('display-metrics-changed',recover);
  win.on('restore',recover);
  win.on('unmaximize',recover);
  win.on('close',()=>save(win.getNormalBounds()));
  win.on('closed',()=>{
    screen.removeListener('display-removed',recover);
    screen.removeListener('display-metrics-changed',recover);
  });
}

export function screenWindowBounds(width:number,height:number,minWidth:number,minHeight:number,parent?:BrowserWindow|null) {
  const area=(parent?screen.getDisplayMatching(parent.getBounds()):screen.getDisplayNearestPoint(screen.getCursorScreenPoint())).workArea;
  width=Math.min(width,area.width);height=Math.min(height,area.height);
  return {x:area.x+Math.floor((area.width-width)/2),y:area.y+Math.floor((area.height-height)/2),width,height,minWidth:Math.min(minWidth,area.width),minHeight:Math.min(minHeight,area.height),maxWidth:area.width,maxHeight:area.height};
}

export function keepWindowOnScreen(win:BrowserWindow,minWidth:number,minHeight:number) {
  let adjusting=false;
  const constrain=()=>{
    if(win.isDestroyed()||adjusting)return;
    adjusting=true;
    try {
      const b=win.getBounds(),a=screen.getDisplayMatching(b).workArea;
      win.setMinimumSize(Math.min(minWidth,a.width),Math.min(minHeight,a.height));win.setMaximumSize(a.width,a.height);
      const width=Math.min(b.width,a.width),height=Math.min(b.height,a.height);
      const next={x:Math.max(a.x,Math.min(b.x,a.x+a.width-width)),y:Math.max(a.y,Math.min(b.y,a.y+a.height-height)),width,height};
      if(Object.keys(next).some(k=>next[k as keyof typeof next]!==b[k as keyof typeof b]))win.setBounds(next);
    } finally {adjusting=false;}
  };
  win.on('resize',constrain);win.on('move',constrain);
  screen.on('display-metrics-changed',constrain);screen.on('display-removed',constrain);
  win.on('closed',()=>{screen.removeListener('display-metrics-changed',constrain);screen.removeListener('display-removed',constrain);});
}
