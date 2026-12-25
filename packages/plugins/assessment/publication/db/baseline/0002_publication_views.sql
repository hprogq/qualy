-- When somebody first saw what was published of them stays as it was noted.
--
-- It is what a dispute is settled by, so it is written once and neither moved
-- nor taken back; it goes with the publication, which once it was seen goes
-- only with its round. The guard is the one the copy has (0001).
create or replace trigger assessment_publication_kept before update or delete on assessment_publication_views
  for each row execute function assessment_publication_kept();
