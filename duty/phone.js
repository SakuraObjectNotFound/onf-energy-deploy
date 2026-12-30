// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
const sizes=document.querySelector('select')
const stage=document.querySelector('main')
const device=document.querySelector('iframe')
const statusText=document.querySelector('output')
function adjust(){
 const style=getComputedStyle(stage)
 const availableWidth=stage.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)
 const availableHeight=stage.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)
 const width=Number(sizes.value)
 const height=({568:320,740:360,844:390})[width]||Math.max(480,Math.floor(availableHeight))
 const scale=Math.min(1,availableWidth/width,availableHeight/height)
 device.style.width=width+'px'
 device.style.height=height+'px'
 device.style.transform='scale('+scale+')'
 const label=width+' × '+height+' · '+Math.round(scale*100)+'%'
 if(statusText.textContent!==label)statusText.textContent=label
}
sizes.addEventListener('change',adjust)
new ResizeObserver(adjust).observe(stage)
adjust()
