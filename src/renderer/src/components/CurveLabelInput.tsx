import React,{useRef} from 'react';
import { editLabelScripts,labelSegments,setLabelFormat,type LabelFormat,type LabelScript } from '../../../shared/labelFormatting';

export function CurveLabelInput({value,scripts=[],onEdit,inputRef,...props}:Omit<React.InputHTMLAttributes<HTMLInputElement>,'value'|'onChange'> & {value:string;scripts?:LabelScript[];onEdit:(value:string,scripts:LabelScript[])=>void;inputRef?:React.Ref<HTMLInputElement>}) {
  const fieldRef=useRef<HTMLInputElement|null>(null);
  const apply=(format:LabelFormat)=>{
    const field=fieldRef.current;if(!field)return;
    const start=field.selectionStart??0,end=field.selectionEnd??0;
    onEdit(value,setLabelFormat(value,scripts,start,end,format));
    requestAnimationFrame(()=>{field.focus();field.setSelectionRange(start,end);});
  };
  return <><input {...props} ref={field=>{fieldRef.current=field;if(typeof inputRef==='function')inputRef(field);else if(inputRef)(inputRef as React.MutableRefObject<HTMLInputElement|null>).current=field;}} value={value} onChange={event=>onEdit(event.target.value,editLabelScripts(value,event.target.value,scripts))}
    onKeyDown={event=>{
      if((event.ctrlKey||event.metaKey)&&['+','=','-','b','i'].includes(event.key.toLowerCase())){
        event.preventDefault();event.stopPropagation();
        apply(event.key.toLowerCase()==='b'?'bold':event.key.toLowerCase()==='i'?'italic':event.key==='-'?'super':'sub');
      }else props.onKeyDown?.(event);
    }}/><div role="toolbar" aria-label="Selected text formatting" className="flex flex-wrap gap-1">{(['regular','bold','italic','sub','super'] as const).map(format=><button key={format} type="button" className="btn-w32 px-1" onMouseDown={event=>event.preventDefault()} onClick={()=>apply(format)}>{({regular:'Regular',bold:'Bold',italic:'Italic',sub:'Subscript',super:'Superscript'})[format]}</button>)}</div><div aria-label="Curve label formatting preview" className="my-1 break-words">{labelSegments(value,scripts).map((part,i)=><span key={i} style={{fontWeight:part.bold?'bold':'normal',fontStyle:part.italic?'italic':'normal'}}>{part.script==='sub'?<sub>{part.text}</sub>:part.script==='super'?<sup>{part.text}</sup>:part.text}</span>)}</div><p className="mb-2 text-xs text-gray-500">Select text: Ctrl+B bold; Ctrl+I italic; Ctrl + + subscript; Ctrl + − superscript. Regular clears bold and italic.</p></>;
}
