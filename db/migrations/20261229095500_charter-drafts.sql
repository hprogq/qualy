-- rollout: expand

-- What a model proposed out of long passages names the paragraphs of the file from now on, and no
-- longer the clauses they were at the time: what was proposed before and nobody took is asked for anew.
update "charter_editions" set "drafts" = null, "tidying" = 'proposed' where "drafts" is not null;
