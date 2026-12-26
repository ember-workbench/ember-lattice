// The tabs of the four views follow the WAI-ARIA APG tabs pattern: one tab stop, the arrow keys,
// Home and End move the selection.
for (const list of document.querySelectorAll('[role="tablist"]')) {
  const tabs = [...list.querySelectorAll('[role="tab"]')]

  const select = tab => {
    for (const other of tabs) {
      const selected = other === tab
      other.setAttribute('aria-selected', String(selected))
      other.dataset.state = selected ? 'active' : 'inactive'
      other.tabIndex = selected ? 0 : -1
      document.getElementById(other.getAttribute('aria-controls')).hidden = !selected
    }
  }

  for (const tab of tabs) tab.addEventListener('click', () => select(tab))

  list.addEventListener('keydown', event => {
    const index = tabs.indexOf(document.activeElement)
    if (index === -1) return
    const rtl = getComputedStyle(list).direction === 'rtl'
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key]
    let next
    if (step) next = tabs[(index + step + tabs.length) % tabs.length]
    else if (event.key === 'Home') next = tabs[0]
    else if (event.key === 'End') next = tabs[tabs.length - 1]
    else return
    event.preventDefault()
    select(next)
    next.focus()
  })
}
