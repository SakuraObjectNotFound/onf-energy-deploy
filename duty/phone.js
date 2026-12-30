// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
const sizes=document.querySelector('select')
function adjust(){
 const device=document.querySelector('iframe')
 device.style.width=sizes.value+'px'
 device.style.height=({'568':'320px','740':'360px','844':'390px'})[sizes.value]||'100%'
}
sizes.addEventListener('change',adjust)
adjust()
