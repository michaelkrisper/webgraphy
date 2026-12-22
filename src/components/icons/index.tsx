import { createElement, type SVGProps } from "react";
import * as data from "./iconData";

export interface IconProps extends SVGProps<SVGSVGElement> {
	size?: number;
}

export type IconComponent = (props: IconProps) => React.JSX.Element;

/** Decorative unless the caller gives it an accessible name. */
function icon({ name, nodes }: data.IconData): IconComponent {
	return function Icon({ size = 24, color, className, ...rest }) {
		const named = "aria-label" in rest || "aria-labelledby" in rest;
		return (
			<svg
				xmlns="http://www.w3.org/2000/svg"
				width={size}
				height={size}
				viewBox="0 0 24 24"
				fill="none"
				stroke={color ?? "currentColor"}
				strokeWidth={2}
				strokeLinecap="round"
				strokeLinejoin="round"
				className={`lucide lucide-${name}${className ? ` ${className}` : ""}`}
				aria-hidden={named ? undefined : "true"}
				{...rest}
			>
				{nodes.map(([tag, attributes], i) =>
					createElement(tag, { key: i, ...attributes }),
				)}
			</svg>
		);
	};
}

export const AlertCircle = icon(data.AlertCircle);
export const ArrowUpDown = icon(data.ArrowUpDown);
export const Calculator = icon(data.Calculator);
export const Cat = icon(data.Cat);
export const ChartGantt = icon(data.ChartGantt);
export const Check = icon(data.Check);
export const ChevronDown = icon(data.ChevronDown);
export const ChevronRight = icon(data.ChevronRight);
export const ClipboardCopy = icon(data.ClipboardCopy);
export const Clock = icon(data.Clock);
export const Code = icon(data.Code);
export const Columns3 = icon(data.Columns3);
export const CornerLeftUp = icon(data.CornerLeftUp);
export const Crosshair = icon(data.Crosshair);
export const Download = icon(data.Download);
export const Expand = icon(data.Expand);
export const Eye = icon(data.Eye);
export const EyeOff = icon(data.EyeOff);
export const FilePlus = icon(data.FilePlus);
export const FileSpreadsheet = icon(data.FileSpreadsheet);
export const FlaskConical = icon(data.FlaskConical);
export const FolderOpen = icon(data.FolderOpen);
export const Grid3x3 = icon(data.Grid3x3);
export const GripVertical = icon(data.GripVertical);
export const HardDrive = icon(data.HardDrive);
export const Hash = icon(data.Hash);
export const Image = icon(data.Image);
export const ImageDown = icon(data.ImageDown);
export const Keyboard = icon(data.Keyboard);
export const List = icon(data.List);
export const Moon = icon(data.Moon);
export const MoreHorizontal = icon(data.MoreHorizontal);
export const MoveHorizontal = icon(data.MoveHorizontal);
export const PanelRightClose = icon(data.PanelRightClose);
export const Pencil = icon(data.Pencil);
export const Plus = icon(data.Plus);
export const Rows3 = icon(data.Rows3);
export const Save = icon(data.Save);
export const Scale = icon(data.Scale);
export const Spline = icon(data.Spline);
export const SquareFunction = icon(data.SquareFunction);
export const Sun = icon(data.Sun);
export const Table = icon(data.Table);
export const Tag = icon(data.Tag);
export const Terminal = icon(data.Terminal);
export const Trash2 = icon(data.Trash2);
export const X = icon(data.X);
