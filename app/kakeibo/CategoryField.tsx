"use client";

import {useEffect,useRef,useState,type ChangeEvent,type KeyboardEvent} from "react";
import {createClient} from "@/lib/supabase/client";

export function useCategoryHistory(owner:string,enabled:boolean){
  const [history,setHistory]=useState<string[]>([]);
  useEffect(()=>{
    if(!enabled)return;
    let live=true;
    async function load(){
      const db=createClient();
      const found=new Set<string>();
      for(const table of ["household_fixed_costs","household_entries"]){
        let cursor="";
        while(live){
          // Skip all remaining occurrences of the final category on each page.
          const query=db.from(table).select("category").eq("user_id",owner).order("category").limit(500);
          const {data,error}=await (cursor?query.gt("category",cursor):query);
          if(!live||error||!data?.length)break;
          for(const row of data)found.add(row.category.trim());
          const next=data.at(-1)!.category;
          if(next===cursor||data.length<500)break;
          cursor=next;
        }
      }
      if(live)setHistory([...found]);
    }
    void load();
    return ()=>{live=false};
  },[owner,enabled]);
  return history;
}

export function categoryOptions(values:string[]){
  return [...new Set([...values,"食費","交通費","日用品","通信費","車関係","給与","未分類"].filter(Boolean))]
    .sort((a,b)=>a.localeCompare(b,"ja"));
}

type Props={
  options:string[]; value:string; className:string; name?:string; required?:boolean;
  "aria-label"?:string; "data-col"?:string;
  onChange:(e:ChangeEvent<HTMLInputElement|HTMLSelectElement>)=>void;
  onKeyDown?:(e:KeyboardEvent<HTMLElement>)=>void;
  onFocus?:()=>void;
};

export default function CategoryField({options,...props}:Props){
  const input=useRef<HTMLInputElement>(null);
  const menu=useRef<HTMLSelectElement>(null);
  return <span className="relative block">
    <input {...props} ref={input} maxLength={60} autoComplete="off" style={{paddingRight:34}}
      onFocus={e=>{e.target.select();props.onFocus?.()}}
      onKeyDown={e=>{
        if(e.key==="ArrowDown"&&!e.nativeEvent.isComposing){
          e.preventDefault();
          menu.current?.focus();
          try{menu.current?.showPicker?.()}catch{/* native select remains focused */}
        }else props.onKeyDown?.(e);
      }}/>
    <span className="absolute inset-y-0 right-1 grid w-7 place-items-center rounded text-blue-800 focus-within:ring-2">
      <span aria-hidden="true">▼</span>
      <select ref={menu} data-category-picker="" className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        aria-label={(props["aria-label"]??"勘定区分")+"の候補"} title="勘定区分を選択"
        value={options.includes(props.value)?props.value:""}
        onFocus={props.onFocus}
        onChange={e=>{props.onChange(e);input.current?.focus()}}>
        <option value="" disabled>勘定区分を選択</option>
        {options.map(v=><option key={v} value={v}>{v}</option>)}
      </select>
    </span>
  </span>;
}
