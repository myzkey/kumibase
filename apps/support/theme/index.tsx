import { DocContent, HomeLayout as DefaultHomeLayout, type HomeLayoutProps } from "@rspress/core/theme-original";

function HomeLayout(props: HomeLayoutProps) {
  return (
    <main>
      <DefaultHomeLayout
        {...props}
        afterFeatures={
          <div className="rp-doc rspress-doc support-home-content">
            <DocContent components={undefined} isOverviewPage />
          </div>
        }
      />
    </main>
  );
}

export { HomeLayout };
export * from "@rspress/core/theme-original";
