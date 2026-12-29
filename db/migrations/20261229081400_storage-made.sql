-- rollout: expand
-- What the server makes of a file itself - a picture of one of its pages - is kept beside the
-- files people upload, and weighs on no person's allowance.
alter table "storage_upload_reservations" add "made" boolean not null default false;

alter table "storage_attachments" add "made" boolean not null default false;
