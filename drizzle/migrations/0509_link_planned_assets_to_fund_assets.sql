ALTER TABLE public.fund_target_assets ADD COLUMN IF NOT EXISTS portfolio_asset_id uuid REFERENCES public.portfolio_assets(id);
ALTER TABLE public.fund_proposed_assets ADD COLUMN IF NOT EXISTS portfolio_asset_id uuid REFERENCES public.portfolio_assets(id);
CREATE INDEX IF NOT EXISTS fund_target_assets_portfolio_asset_idx ON public.fund_target_assets (portfolio_asset_id);
CREATE INDEX IF NOT EXISTS fund_proposed_assets_portfolio_asset_idx ON public.fund_proposed_assets (portfolio_asset_id);

CREATE OR REPLACE FUNCTION public.check_planned_asset_link() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  asset_fund uuid;
  row_fund uuid;
BEGIN
  IF NEW.portfolio_asset_id IS NULL THEN RETURN NEW; END IF;
  SELECT offering_id INTO asset_fund FROM public.portfolio_assets WHERE id = NEW.portfolio_asset_id;
  IF TG_TABLE_NAME = 'fund_proposed_assets' THEN
    row_fund := NEW.offering_id;
  ELSE
    SELECT offering_id INTO row_fund FROM public.fund_setups WHERE id = NEW.setup_id;
  END IF;
  IF asset_fund IS NULL OR row_fund IS NULL OR asset_fund <> row_fund THEN
    RAISE EXCEPTION 'The linked asset must belong to the same fund.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS check_target_asset_link ON public.fund_target_assets;
CREATE TRIGGER check_target_asset_link BEFORE INSERT OR UPDATE OF portfolio_asset_id ON public.fund_target_assets
  FOR EACH ROW EXECUTE FUNCTION public.check_planned_asset_link();
DROP TRIGGER IF EXISTS check_proposed_asset_link ON public.fund_proposed_assets;
CREATE TRIGGER check_proposed_asset_link BEFORE INSERT OR UPDATE OF portfolio_asset_id ON public.fund_proposed_assets
  FOR EACH ROW EXECUTE FUNCTION public.check_planned_asset_link();