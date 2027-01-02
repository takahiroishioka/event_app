export default function TaskSpaceLink({month, separate=false}:{month:string; separate?:boolean}) {
  return <a className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-bold text-teal-900 hover:bg-teal-100"
    rel="noreferrer" target={separate?"_blank":undefined}
    href={"https://stamp-app-wheat.vercel.app/communities/1d130a35-c746-4984-ac74-3f7a8ae6470b/tasks?month="+encodeURIComponent(month)}>
    TASKSPACE{separate?" ↗":""}
  </a>;
}
