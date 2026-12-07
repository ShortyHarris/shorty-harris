-- /docs is a public route. Let signed-out visitors read published client docs.
-- Admin-only and internal articles, and drafts, stay hidden (audience/status check).
create policy public_read_docs_articles
  on public.docs_articles
  for select
  to anon
  using (
    status = 'published'
    and audience in ('client', 'both')
  );
