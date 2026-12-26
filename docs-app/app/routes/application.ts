import Route from '@ember/routing/route'
import { service } from '@ember/service'
import rehypeShikiFromHighlighter from '@shikijs/rehype/core'
import { setupKolay } from 'kolay/setup'
import type RouterService from '@ember/routing/router-service'
import type { Manifest } from 'kolay'
import { CODE_THEMES, highlighter } from '../highlight.ts'
import { routeLinks } from '../links.ts'
import { Example } from '../components/example.gts'
import { SectionList } from '../components/section-list.gts'
import { PackageReference } from '../components/package-reference.gts'

export default class ApplicationRoute extends Route {
  @service declare router: RouterService

  constructor(...args: ConstructorParameters<typeof Route>) {
    super(...args)
    routeLinks(this, this.router)
  }

  async model(): Promise<{ manifest: Manifest }> {
    const shiki = await highlighter()

    const manifest = await setupKolay(this, {
      // Usable in any page without an import.
      topLevelScope: { Example, SectionList, PackageReference },
      rehypePlugins: [[rehypeShikiFromHighlighter, shiki, CODE_THEMES]],
    })

    return { manifest }
  }
}
