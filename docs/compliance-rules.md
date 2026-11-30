# India calling policy

## Calling windows and numbering

- RBI restricts covered overdue-loan recovery calls before 08:00 and after 19:00 and prohibits persistent calls, intimidation, anonymous or threatening calls, and false or misleading representations. Check the applicable directions for the entity type. [RBI Commercial Banks Responsible Business Conduct Directions, paragraphs 440–446](https://rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13140) and [RBI NBFC Responsible Business Conduct Directions, paragraph 100](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12942)
- RBI treats microfinance recovery calls before 09:00 and after 18:00 as harsh practice. Microfinance has separate conduct requirements. [RBI Commercial Banks Responsible Business Conduct Directions, paragraphs 407–413](https://rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13140)
- TRAI distinguishes promotional, service, and transactional calls. Adding promotional content makes the call promotional. Check subscriber preferences, consent and applicable time bands through the access provider, and use the numbering range assigned for the purpose. [TRAI consolidated TCCCPR, regulation 2 and schedules I and II](https://www.trai.gov.in/sites/default/files/2026-11/CR_10112026.pdf)
- RBI directs regulated financial entities to use the 140 series for promotional calls and the 1600 series for transactional and service calls. TRAI has issued a phased 1600 adoption direction for covered financial entities and separate 1601 directions for eligible entities in other sectors. [RBI regulatory safeguards for voice calls and SMS](https://www.rbi.org.in/scripts/FS_Notification.aspx?Id=12770&Mode=0), [TRAI 1600-series direction](https://www.trai.gov.in/direction-regarding-phase-wise-implementation-mandatory-adoption-1600-series-numbers-rbi-sebi-and), and [TRAI 1601-series direction](https://www.trai.gov.in/sites/default/files/2026-11/Direction_27112026.pdf)

| Canopy policy | Local window | Caller ID prefix |
| --- | --- | --- |
| Service | 09:00–19:00 | Set the workspace’s assigned prefix when applicable |
| Promotional | 10:00–19:00 | +91140 |
| Regulated loan recovery | 08:00–19:00 | +911600 |
| Microfinance loan recovery | 09:00–18:00 | +911600 |

Canopy excludes the closing minute, uses the recorded contact time zone or the configured workspace default, and counts reservations against a rolling 24-hour limit across agents. The service and promotional windows and the default of three attempts are workspace controls. An ambiguous provider response still consumes a reservation. A confirmed callback that lands outside the policy window is marked blocked with the original slot and reason.

## Disclosures and fair conduct

Housing finance companies must make the representative’s identity and authority known at first contact and ensure the customer knows that recovery calls are being recorded. Review the applicable entity’s rules and recording configuration. Canopy’s disclosure capability calls for identifying the automated assistant and organization, disclosing applicable recording, explaining how to stop future calls, and avoiding threats and misleading statements. The automated-assistant introduction is a Canopy standard. [RBI Housing Finance Company Responsible Business Conduct Directions, recovery-agent provisions](https://rbi.org.in/scripts/BS_ViewMasDirections.aspx?id=12939)

Apply the disclosure instructions from the console to each Sarvam agent, include the applicable introduction in each language’s greeting, and commit the agent before using that version. Check separately that the callback’s localized greeting override and the agent’s first turn meet the workspace disclosure wording. Sarvam’s greeting is preset text and separate from the agent’s instructions. [Sarvam greeting and instruction guide](https://docs.sarvam.ai/voice-agents/build/system-prompt)

## Provider and audit coverage

Canopy stores a pre-dial decision for immediate calls, due callbacks, and CSV review. The fixture provides a synthetic blocked preference for one test number. Live promotional calls stay blocked until an access-provider preference and consent integration is available. For other call purposes, the record distinguishes local policy approval from national registry verification. The operator must confirm the applicable call classification and authorization through its access provider.

CSV uploads support production review. The loopback Sarvam fixture accepts approved rows as a cohort. Live cohort dispatch needs a gate at actual dial time because Sarvam schedules recipients after upload and may redial them. A successful CSV precheck can become stale after an opt-out. [Sarvam cohort API](https://docs.sarvam.ai/voice-agents/api/campaigns/cohorts/stream) and [Sarvam campaign scheduling and retries](https://docs.sarvam.ai/voice-agents/deploy/campaigns/create-campaign)

The versioned English and Hindi/Hinglish transcript checks flag findings for supervisor review and record explicit caller opt-outs. These checks use the verified transcript and known phrases. They cannot review missing audio, all paraphrases, or every disputed outcome. The JSON export includes the stored transcript, gate and audit evidence, and available takeover segments. For the manual check, have a test caller say “mujhe call mat karna” on an authorized live call, then confirm the inbox records the opt-out and a second attempt is blocked.
