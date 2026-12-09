import type { Asset, Series, SeriesUpdate } from "@shared/ipc";
import { type NewScriptProduct, newScriptProduct } from "@shared/product-mix";
import { useState } from "react";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { refreshWorkspace, useWorkspace } from "@/lib/workspace";
import { AssetPicker, AssetThumb, thumbShape } from "./asset-picker";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "./ui/menu";
import { SettingChip } from "./ui/setting-chip";

const SHARE = "share";
const NONE = "none";

const radioValue = (next: NewScriptProduct) => (typeof next === "string" ? next : next.productId);

function ProductName({ product }: { product: Asset }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <AssetThumb asset={product} className={cn("border-0", thumbShape("product", "sm"))} />
      <span className="max-w-40 truncate">{product.name}</span>
    </span>
  );
}

export function ProductChoiceChip({
  series,
  onError,
}: {
  series: Series;
  onError: (message: string | null) => void;
}) {
  const assets = useWorkspace().assets;
  const [picking, setPicking] = useState(false);
  const products = series.productIds.flatMap(
    (id) => assets.find((a) => a.id === id && a.kind === "product") ?? [],
  );
  const next = newScriptProduct(series);
  const shown =
    typeof next === "string" ? undefined : products.find((p) => p.id === next.productId);

  const save = async (change: Omit<SeriesUpdate, "id">) => {
    onError(null);
    try {
      await api.invoke("series:update", { id: series.id, ...change });
      await refreshWorkspace();
    } catch (e) {
      onError(errorMessage(e));
    }
  };

  const choose = (value: string) =>
    save({
      productChoice: value === SHARE ? null : value === NONE ? NONE : { productId: value },
    });

  const confirmPicked = (ids: string[]) => {
    const added = ids.filter((id) => !series.productIds.includes(id));
    const [only, ...more] = added;
    return save({
      productIds: ids,
      ...(only && !more.length ? { productChoice: { productId: only } } : {}),
    });
  };

  return (
    <>
      <Menu>
        <MenuTrigger
          render={
            <SettingChip
              label="Sản phẩm"
              value={
                shown ? <ProductName product={shown} /> : next === SHARE ? "Tự chia" : "Không có"
              }
            />
          }
        />
        <MenuPopup align="start" className="min-w-56">
          <MenuRadioGroup value={radioValue(next)} onValueChange={(v) => void choose(String(v))}>
            {products.length > 1 && <MenuRadioItem value={SHARE}>Tự chia</MenuRadioItem>}
            {products.map((product) => (
              <MenuRadioItem key={product.id} value={product.id}>
                <ProductName product={product} />
              </MenuRadioItem>
            ))}
            <MenuRadioItem value={NONE}>Không có sản phẩm</MenuRadioItem>
          </MenuRadioGroup>
          <MenuSeparator />
          <MenuItem onClick={() => setPicking(true)}>Thêm sản phẩm…</MenuItem>
        </MenuPopup>
      </Menu>
      <AssetPicker
        kind="product"
        open={picking}
        onOpenChange={setPicking}
        selected={series.productIds}
        onConfirm={(ids) => void confirmPicked(ids)}
      />
    </>
  );
}
