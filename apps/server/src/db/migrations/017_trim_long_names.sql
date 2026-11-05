-- Nicknames are 24 characters at most (social/nickname.ts), but some were
-- stored before that limit existed. Cut every stored copy to 24 characters
-- (char_length counts code points, like the rule does), then drop the spaces
-- or an emoji joiner the cut may leave at the end.
UPDATE players SET nickname = rtrim(left(nickname, 24), U&' \200D') WHERE char_length(nickname) > 24;
UPDATE daily_scores SET nickname = rtrim(left(nickname, 24), U&' \200D') WHERE char_length(nickname) > 24;
UPDATE plaza_messages SET nickname = rtrim(left(nickname, 24), U&' \200D') WHERE char_length(nickname) > 24;
UPDATE activity_events SET nickname = rtrim(left(nickname, 24), U&' \200D') WHERE char_length(nickname) > 24;
UPDATE club_members SET nickname = rtrim(left(nickname, 24), U&' \200D') WHERE char_length(nickname) > 24;
