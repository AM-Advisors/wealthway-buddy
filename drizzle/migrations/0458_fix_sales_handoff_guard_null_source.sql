CREATE OR REPLACE FUNCTION public.guard_sales_handoff_task()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE actor uuid;
BEGIN
 IF NEW.source <> 'workflow' OR NEW.source_ref IS NULL OR NEW.source_ref NOT LIKE 'sales-handoff:%' THEN RETURN NEW; END IF;
 IF TG_OP = 'UPDATE' THEN
   actor := nullif(current_setting('app.sales_handoff_actor',true),'')::uuid;
   IF actor IS NULL THEN RAISE EXCEPTION 'Update this handoff on the fund page'; END IF;
   IF NEW.source_ref IS DISTINCT FROM OLD.source_ref OR NEW.offering_id IS DISTINCT FROM OLD.offering_id OR NEW.client_id IS DISTINCT FROM OLD.client_id OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN RAISE EXCEPTION 'Handoff source is immutable'; END IF;
 ELSE actor := NEW.created_by;
 END IF;
 IF NEW.status IN ('in_progress','done') AND (NEW.assignee_user_id IS NULL OR NEW.due_date IS NULL) THEN RAISE EXCEPTION 'Assign a receiving owner and due date first'; END IF;
 INSERT INTO public.staff_task_events(task_id,actor_user_id,kind,detail) VALUES(NEW.id,actor,'sales_handoff',jsonb_build_object('status',NEW.status,'owner',NEW.assignee_user_id,'due_date',NEW.due_date));
 RETURN NEW;
END $function$;