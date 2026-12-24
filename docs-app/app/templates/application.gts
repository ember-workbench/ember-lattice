import { PageNav } from 'kolay/components'
import { title } from '../titles.ts'
import WorkbenchFooter from '../components/workbench-footer.gts'
import GuidePalette from '../guide-palette.gts'

const LOGO = `${import.meta.env.BASE_URL}logo.svg`
const SITE = 'https://ember-workbench.dev/lattice/'

/** On phones the contents start collapsed, so the page is not pushed below the fold. */
const WIDE = typeof matchMedia === 'function' && matchMedia('(min-width: 861px)').matches

/** The guide's chrome: header, contents and the shared Ember Workbench footer. */
<template>
  <header class='guide-header'>
    <a class='guide-brand' href={{SITE}}>
      <img src={{LOGO}} alt='' width='26' height='26' />
      <strong>Lattice</strong>
      <span class='guide-tag'>Guide</span>
    </a>
    <nav aria-label='Site'>
      {{! Joinery's styles apply inside a data-style scope (joinery-css.mjs), as in a preview. }}
      <div class='guide-search-scope' data-style='nova'><GuidePalette /></div>
      <a href={{SITE}}>Home</a>
      <a href='https://github.com/ember-workbench/ember-lattice'>GitHub</a>
    </nav>
  </header>

  <div class='guide-layout'>
    <details class='guide-sidebar' open={{WIDE}}>
      <summary>Contents</summary>
      <PageNav aria-label='Guide'>
        <:page as |x|>
          <x.Link>{{title x.page.name}}</x.Link>
        </:page>
        <:collection as |x|>
          {{#if x.index}}
            <x.index.Link>{{title x.collection.name}}</x.index.Link>
          {{else}}
            {{title x.collection.name}}
          {{/if}}
        </:collection>
      </PageNav>
    </details>

    <main class='guide-main'>
      {{outlet}}
    </main>
  </div>

  <WorkbenchFooter />
</template>
