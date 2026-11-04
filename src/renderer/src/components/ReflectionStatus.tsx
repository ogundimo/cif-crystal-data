import React,{useSyncExternalStore} from 'react';
import { reflectionStatusStore } from '../reflectionStatus';
export default function ReflectionStatus({normal}:{normal:string}){
 const reflection=useSyncExternalStore(reflectionStatusStore.subscribe,reflectionStatusStore.getSnapshot,reflectionStatusStore.getSnapshot);
 return <span data-testid="reflection-status" data-reflection-active={reflection!==null} className="block min-w-0 truncate whitespace-nowrap">{reflection??normal}</span>;
}
