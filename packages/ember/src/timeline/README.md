# Timeline

`LatticeTimeline` shows one row for each item, with a bar on a number axis. The decision is
`docs/adr/0031-timeline-view/index.html`. The guide page is `surfaces/timeline`.

```hbs
<LatticeTimeline
  @items={{this.tasks}}
  @label='Plan'
  @axisLabel='Points of difficulty'
  @band={{this.band}}
  @onSelect={{this.select}}
  as |task|
>
  {{task.title}}
</LatticeTimeline>
```

## The DOM

- `.lt-timeline-root` holds the variables of the layout: `--lt-timeline-row`,
  `--lt-timeline-header`, `--lt-timeline-track` and `--lt-timeline-foot`.
- `.lt-timeline` is the `role=grid`. `aria-rowcount` counts the axis row, the group rows, the
  bar rows and the band row.
- `.lt-timeline-scroller` is the one scroll element. The row virtualizer and the horizontal
  virtualizer of the ticks both read it.
- `.lt-timeline-head` is the axis row. It sticks to the top.
- `.lt-timeline-layer` is under the rows: the grid lines, and one SVG of links for the rows near
  the view.
- `.lt-timeline-body` holds the rows. A bar row has a `rowheader` (the block) and a `gridcell`
  with `data-bar-id`, `data-start`, `data-end`, `data-tone` and `data-critical`.
- `.lt-timeline-foot` is the band row. It sticks to the bottom.

## Rules

- All rows have one height (`@rowHeight`), so the place of a row comes from its index. A link
  to a row that does not render still shows.
- The tab stop stays rendered out of range, as the active item of the list (ADR 0002).
- The name of a bar is its label, then its description, so it has the visible text (WCAG 2.5.3).
