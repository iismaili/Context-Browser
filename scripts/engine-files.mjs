/** The answer service and every module it imports; experiments and data stay out. */
export const ENGINE_FILES = [
  ...'adaptive answer_pages auto_search autonomous bartin_evidence bartin_review candidate_check comparison context_links discover entity_review graph_view html_structure open_relations page_question passages relevance resolve_roles summary verify_graph'
    .split(' ')
    .map((name) => `evaluation/${name}.py`),
  'skills/web_search.py',
  'requirements.txt',
];
