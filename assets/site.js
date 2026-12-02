const status = document.createElement("div");
status.className = "network-status";
status.setAttribute("role", "status");
status.setAttribute("aria-live", "polite");
document.body.appendChild(status);

function updateNetworkStatus() {
  const offline = !navigator.onLine;
  document.body.classList.toggle("is-offline", offline);
  status.textContent = offline ? "当前离线：请联网后验证登录" : "";
}

window.addEventListener("online", updateNetworkStatus);
window.addEventListener("offline", updateNetworkStatus);
updateNetworkStatus();

const syncScrollState=()=>document.body.classList.toggle('is-scrolled',window.scrollY>8);
window.addEventListener('scroll',syncScrollState,{passive:true});syncScrollState();
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js?v=8',{updateViaCache:'none'}).catch(()=>{});
