-- PostKing's seeded style (v1) reshaped for the generic writer in n8n/code/client-style.js:
-- one rule per line in style_prompt (the writer adds opening, ask, sign-off, length and
-- subject rules itself), length 'standard' (the 65-95 word three-paragraph shape), the
-- offer in lowercase so it reads inside a sentence, and the follow-up subject template.
-- Edited in place rather than as v2: v1 has not been used to write any email yet.
update public.email_style_versions
set style_prompt = concat_ws(E'\n',
      'MIDDLE: their problem and the benefit. Marketing takes time and freelancers cost a lot, so PostKing keeps their social media posting going and more people visit their website. Say it in plain words, do not describe the software.',
      'Never open with PostKing or what PostKing builds. No links. No praise, no hype, no jargon.',
      'Follow-up subject: marketing help for {business}'),
    offer = 'a free 30-minute audit with a marketing expert',
    length = 'standard'
where client_id = 'a89e206c-9359-43b4-8249-581537f37a02'
  and version = 1;
