// Public IPC declarations live in src/types. Attach the comment to the export,
// where editors display it on hover, and reject empty documentation blocks.
const requireDocs = {
  create(context) {
    function check(node) {
      if (!node.declaration) return
      const comment = context.sourceCode.getCommentsBefore(node).at(-1)
      if (comment?.type === 'Block' && comment.value.startsWith('*') && /[^*\s]/.test(comment.value)) return
      context.report({ node, message: 'Document this exported contract with a /** ... */ comment.' })
    }
    return { ExportNamedDeclaration: check, ExportDefaultDeclaration: check }
  },
}

export default { meta: { name: 'contracts' }, rules: { 'require-docs': requireDocs } }
